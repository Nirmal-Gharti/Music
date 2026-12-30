import type { AudioEffectsState, ReverbRoomId, SynthPreset } from '../types/media';
import { EQ_FREQUENCIES } from '../data/catalog';

function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

const ROOM_PARAMS: Record<ReverbRoomId, { duration: number; decay: number; damp: number; lpHz: number }> = {
  studio: { duration: 0.72, decay: 3.4, damp: 0.62, lpHz: 4200 },
  club: { duration: 1.05, decay: 2.7, damp: 0.66, lpHz: 3600 },
  hall: { duration: 1.75, decay: 2.4, damp: 0.72, lpHz: 3200 },
  cathedral: { duration: 2.55, decay: 1.9, damp: 0.76, lpHz: 2600 },
};

/**
 * Generates a warm, studio-damped stereo impulse response for the chosen room.
 * Called lazily per room ID and cached inside the engine so startup stays instant.
 */
function createReverbImpulse(ctx: AudioContext, room: ReverbRoomId): AudioBuffer {
  const cfg = ROOM_PARAMS[room] ?? ROOM_PARAMS.studio;
  const rate = ctx.sampleRate;
  const length = Math.floor(rate * cfg.duration);
  const buffer = ctx.createBuffer(2, length, rate);
  for (let ch = 0; ch < 2; ch++) {
    const channelData = buffer.getChannelData(ch);
    let last = 0;
    const preDelay = Math.floor(rate * (room === 'studio' ? 0.008 : room === 'cathedral' ? 0.028 : 0.016));
    for (let i = 0; i < length; i++) {
      if (i < preDelay) {
        channelData[i] = 0;
        continue;
      }
      const progress = (i - preDelay) / Math.max(1, length - preDelay);
      const env = Math.pow(1 - progress, cfg.decay) * Math.min(1, (i - preDelay) / (rate * 0.012));
      const white = Math.random() * 2 - 1;
      last = last * cfg.damp + white * (1 - cfg.damp);
      channelData[i] = last * env * 0.4;
    }
  }
  return buffer;
}

/**
 * Builds a silky, symmetric soft-clipping curve for analog tube/tape warmth.
 * At drive === 0 returns a linear curve (true transparent bypass).
 */
function makeSaturationCurve(amount: number): Float32Array<ArrayBuffer> {
  const samples = 512;
  const curve = new Float32Array(new ArrayBuffer(samples * 4));
  const drive = Math.max(0, Math.min(1, amount));
  if (drive <= 0.001) {
    for (let i = 0; i < samples; i++) {
      curve[i] = (i * 2) / (samples - 1) - 1;
    }
    return curve;
  }
  const k = 1 + drive * 6.5;
  const norm = Math.tanh(k);
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / (samples - 1) - 1;
    // Slight even-harmonic bias for warm tube feel
    curve[i] = (Math.tanh(k * (x + drive * 0.08 * x * x)) / norm) * 0.96;
  }
  return curve;
}

/**
 * Real studio Web Audio DSP engine featuring:
 * - 10-band EQ (lowshelf / peaking / highshelf) with smooth target ramping
 * - Sub-bass harmonic shelf
 * - Analog Tube/Tape saturation (WaveShaperNode with 2x oversampling)
 * - True Mid/Side Stereo Widener (0% mono -> 100% stereo -> 200% ultra-wide)
 * - 4 selectable lazy-cached Convolution Reverb rooms (Studio / Club / Hall / Cathedral)
 * - Stereo Tape Delay / Echo with adjustable time, feedback, and mix
 * - Zero-CPU Audio-Thread 8D Spatial Orbit (native OscillatorNode LFO -> StereoPannerNode)
 * - Studio Dynamics Compressor + Loudness Normalization + Makeup Gain
 * - True-Peak Safety Limiter (prevents digital distortion when boosting bass/gain)
 * - Real-time FFT analyser & gain reduction meter
 */
export class CadenceAudioEngine {
  private ctx: AudioContext | null = null;
  private sourceBus: GainNode | null = null;
  private eqFilters: BiquadFilterNode[] = [];
  private bassFilter: BiquadFilterNode | null = null;
  private saturator: WaveShaperNode | null = null;
  private widthMidGain: GainNode | null = null;
  private widthSideGain: GainNode | null = null;
  private convolver: ConvolverNode | null = null;
  private reverbTone: BiquadFilterNode | null = null;
  private reverbGain: GainNode | null = null;
  private dryGain: GainNode | null = null;
  private delayNode: DelayNode | null = null;
  private delayFeedback: GainNode | null = null;
  private delayWet: GainNode | null = null;
  private panner: StereoPannerNode | null = null;
  private orbitLfo: OscillatorNode | null = null;
  private orbitDepth: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private makeupGain: GainNode | null = null;
  private limiter: DynamicsCompressorNode | null = null;
  private masterGain: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private freqData: Uint8Array<ArrayBuffer> = new Uint8Array(new ArrayBuffer(64));
  private roomBuffers = new Map<ReverbRoomId, AudioBuffer>();
  private activeRoom: ReverbRoomId | null = null;
  private lastWarmth = -1;
  private synthTimer: number | null = null;
  private synthStep = 0;
  private activeSynth: SynthPreset | null = null;
  private isPlayingSynth = false;
  private volume = 0.78;
  private isMuted = false;
  private connectedElements = new WeakSet<HTMLMediaElement>();
  private lastEffects: AudioEffectsState | null = null;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
      this.buildGraph(this.ctx);
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private buildGraph(ctx: AudioContext): void {
    const bus = ctx.createGain();
    // Clean -3.5 dB headroom prevents internal inter-stage clipping
    bus.gain.value = 0.67;

    // 1. 10-band EQ with musical Q
    let prev: AudioNode = bus;
    this.eqFilters = EQ_FREQUENCIES.map((freq, idx) => {
      const filter = ctx.createBiquadFilter();
      filter.type =
        idx === 0 ? 'lowshelf' : idx === EQ_FREQUENCIES.length - 1 ? 'highshelf' : 'peaking';
      filter.frequency.value = freq;
      filter.Q.value = idx === 0 || idx === EQ_FREQUENCIES.length - 1 ? 0.72 : 1.05;
      filter.gain.value = 0;
      prev.connect(filter);
      prev = filter;
      return filter;
    });

    // 2. Dedicated sub-bass harmonic shelf
    const bass = ctx.createBiquadFilter();
    bass.type = 'lowshelf';
    bass.frequency.value = 88;
    bass.gain.value = 0;
    prev.connect(bass);

    // 3. Analog Tube/Tape Saturation
    const saturator = ctx.createWaveShaper();
    saturator.oversample = '2x';
    saturator.curve = makeSaturationCurve(0);
    bass.connect(saturator);

    // 4. Mid/Side Stereo Widener matrix
    //    Mid  = 0.5 * (L + R) * midGain
    //    Side = 0.5 * (L - R) * sideGain
    //    OutL = Mid + Side, OutR = Mid - Side
    const splitter = ctx.createChannelSplitter(2);
    const merger = ctx.createChannelMerger(2);
    const lToMid = ctx.createGain();
    const rToMid = ctx.createGain();
    const lToSide = ctx.createGain();
    const rToSideInv = ctx.createGain();
    const midGain = ctx.createGain();
    const sideGain = ctx.createGain();
    const sideToRInv = ctx.createGain();

    lToMid.gain.value = 0.5;
    rToMid.gain.value = 0.5;
    lToSide.gain.value = 0.5;
    rToSideInv.gain.value = -0.5;
    midGain.gain.value = 1;
    sideGain.gain.value = 1;
    sideToRInv.gain.value = -1;

    saturator.connect(splitter);
    splitter.connect(lToMid, 0);
    splitter.connect(rToMid, 1);
    lToMid.connect(midGain);
    rToMid.connect(midGain);

    splitter.connect(lToSide, 0);
    splitter.connect(rToSideInv, 1);
    lToSide.connect(sideGain);
    rToSideInv.connect(sideGain);

    midGain.connect(merger, 0, 0);
    sideGain.connect(merger, 0, 0);
    midGain.connect(merger, 0, 1);
    sideGain.connect(sideToRInv);
    sideToRInv.connect(merger, 0, 1);

    // 5. Parallel Reverb & Stereo Tape Delay sends
    const dry = ctx.createGain();
    dry.gain.value = 1;

    const revTone = ctx.createBiquadFilter();
    revTone.type = 'lowpass';
    revTone.frequency.value = 3400;
    const convolver = ctx.createConvolver();
    const revWet = ctx.createGain();
    revWet.gain.value = 0;

    const delayTone = ctx.createBiquadFilter();
    delayTone.type = 'lowpass';
    delayTone.frequency.value = 2900;
    const delay = ctx.createDelay(1.2);
    delay.delayTime.value = 0.32;
    const delayFb = ctx.createGain();
    delayFb.gain.value = 0.24;
    const delayWet = ctx.createGain();
    delayWet.gain.value = 0;

    delay.connect(delayTone);
    delayTone.connect(delayFb);
    delayFb.connect(delay);

    // 6. Native Audio-Thread 8D Spatial Orbit (ZERO JS timers / zero UI lag!)
    const panner = ctx.createStereoPanner();
    panner.pan.value = 0;
    const orbitLfo = ctx.createOscillator();
    orbitLfo.type = 'sine';
    orbitLfo.frequency.value = 0.16;
    const orbitDepth = ctx.createGain();
    orbitDepth.gain.value = 0;
    orbitLfo.connect(orbitDepth);
    orbitDepth.connect(panner.pan);
    orbitLfo.start();

    // 7. Studio Compressor + Makeup Gain + Brickwall True-Peak Safety Limiter
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -16;
    compressor.knee.value = 24;
    compressor.ratio.value = 2.5;
    compressor.attack.value = 0.014;
    compressor.release.value = 0.22;

    const makeup = ctx.createGain();
    makeup.gain.value = 1;

    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -1.5;
    limiter.knee.value = 0;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.08;

    const master = ctx.createGain();
    master.gain.value = this.isMuted ? 0 : this.volume;

    const analyser = ctx.createAnalyser();
    analyser.fftSize = 128;
    analyser.smoothingTimeConstant = 0.82;
    this.freqData = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));

    // Wire sends & master bus
    merger.connect(dry);
    merger.connect(convolver);
    convolver.connect(revTone);
    revTone.connect(revWet);
    merger.connect(delay);
    delayTone.connect(delayWet);

    dry.connect(panner);
    revWet.connect(panner);
    delayWet.connect(panner);

    panner.connect(compressor);
    compressor.connect(makeup);
    makeup.connect(limiter);
    limiter.connect(master);
    master.connect(analyser);
    analyser.connect(ctx.destination);

    this.sourceBus = bus;
    this.bassFilter = bass;
    this.saturator = saturator;
    this.widthMidGain = midGain;
    this.widthSideGain = sideGain;
    this.dryGain = dry;
    this.convolver = convolver;
    this.reverbTone = revTone;
    this.reverbGain = revWet;
    this.delayNode = delay;
    this.delayFeedback = delayFb;
    this.delayWet = delayWet;
    this.panner = panner;
    this.orbitLfo = orbitLfo;
    this.orbitDepth = orbitDepth;
    this.compressor = compressor;
    this.makeupGain = makeup;
    this.limiter = limiter;
    this.masterGain = master;
    this.analyser = analyser;

    if (this.lastEffects) {
      this.applyEffects(this.lastEffects);
    }
  }

  public connectMediaElement(el: HTMLMediaElement): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.sourceBus || this.connectedElements.has(el)) return;
    try {
      const node = ctx.createMediaElementSource(el);
      node.connect(this.sourceBus);
      this.connectedElements.add(el);
    } catch {
      // Ignore if element is already routed by browser
    }
  }

  public applyEffects(fx: AudioEffectsState): void {
    this.lastEffects = fx;
    if (!this.ctx) return;

    const now = this.ctx.currentTime;
    const active = fx.enabled;

    // 10-band EQ
    this.eqFilters.forEach((filter, i) => {
      const target = active ? (fx.bands[i] ?? 0) : 0;
      filter.gain.setTargetAtTime(target, now, 0.035);
    });

    // Sub-bass boost shelf
    if (this.bassFilter) {
      this.bassFilter.gain.setTargetAtTime(
        active ? (fx.bassBoost / 100) * 8.5 : 0,
        now,
        0.04
      );
    }

    // Analog Tube/Tape saturation (rebuild curve only when changed noticeably)
    if (this.saturator) {
      const warmth = active ? Math.max(0, Math.min(1, (fx.tubeWarmth ?? 0) / 100)) : 0;
      if (Math.abs(warmth - this.lastWarmth) >= 0.015) {
        this.lastWarmth = warmth;
        this.saturator.curve = makeSaturationCurve(warmth);
      }
    }

    // Mid/Side Stereo Widener (0% mono -> 100% stereo -> 200% ultra-wide)
    if (this.widthMidGain && this.widthSideGain) {
      const widthPct = active ? Math.max(0, Math.min(200, fx.stereoWidth ?? 100)) : 100;
      const sideFactor = widthPct / 100;
      // Gently attenuate mid slightly when widening heavily so perceived volume stays balanced
      const midFactor = widthPct > 100 ? Math.max(0.82, 1 - (sideFactor - 1) * 0.14) : 1;
      this.widthMidGain.gain.setTargetAtTime(midFactor, now, 0.04);
      this.widthSideGain.gain.setTargetAtTime(sideFactor, now, 0.04);
    }

    // Convolution Reverb with lazy room IR caching
    if (this.reverbGain && this.dryGain && this.convolver && this.reverbTone) {
      const room: ReverbRoomId = fx.reverbRoom ?? 'studio';
      const wet = active ? (fx.reverb / 100) * 0.48 : 0;
      if (wet > 0 && this.activeRoom !== room) {
        let buf = this.roomBuffers.get(room);
        if (!buf) {
          buf = createReverbImpulse(this.ctx, room);
          this.roomBuffers.set(room, buf);
        }
        this.convolver.buffer = buf;
        this.activeRoom = room;
        this.reverbTone.frequency.setTargetAtTime(ROOM_PARAMS[room].lpHz, now, 0.05);
      }
      this.reverbGain.gain.setTargetAtTime(wet, now, 0.055);
      this.dryGain.gain.setTargetAtTime(1 - wet * 0.22, now, 0.055);
    }

    // Stereo Tape Delay / Echo
    if (this.delayNode && this.delayWet && this.delayFeedback) {
      const dw = active ? (fx.delay / 100) * 0.36 : 0;
      const dMs = Math.max(80, Math.min(650, fx.delayTimeMs ?? 300));
      const dFb = active ? Math.max(0, Math.min(0.65, (fx.delayFeedback ?? 26) / 100)) : 0;
      this.delayNode.delayTime.setTargetAtTime(dMs / 1000, now, 0.08);
      this.delayWet.gain.setTargetAtTime(dw, now, 0.05);
      this.delayFeedback.gain.setTargetAtTime(dFb, now, 0.05);
    }

    // Audio-thread 8D Spatial Orbit (ZERO JS timers!)
    if (this.orbitLfo && this.orbitDepth) {
      const speed = Math.max(0.05, Math.min(0.8, fx.spatialSpeed ?? 0.16));
      const depth = active && fx.spatial8d ? Math.max(0, Math.min(0.92, ((fx.spatialDepth ?? 82) / 100) * 0.92)) : 0;
      this.orbitLfo.frequency.setTargetAtTime(speed, now, 0.08);
      this.orbitDepth.gain.setTargetAtTime(depth, now, 0.08);
    }

    // Studio Compressor & Loudness Maximizer
    if (this.compressor) {
      const compAmt = active ? Math.max(0, Math.min(100, fx.compressor ?? (fx.loudnessNormalize ? 45 : 0))) : 0;
      const effectiveAmt = active && fx.loudnessNormalize ? Math.max(compAmt, 38) : compAmt;
      const threshold = -4 - (effectiveAmt / 100) * 24; // -4 dB to -28 dB
      const ratio = 1 + (effectiveAmt / 100) * 5.5; // 1:1 to 6.5:1
      this.compressor.threshold.setTargetAtTime(threshold, now, 0.05);
      this.compressor.ratio.setTargetAtTime(ratio, now, 0.05);
      this.compressor.knee.setTargetAtTime(effectiveAmt > 60 ? 12 : 24, now, 0.05);
    }

    // Makeup gain (dB -> linear)
    if (this.makeupGain) {
      const db = active ? Math.max(-6, Math.min(6, fx.makeupGainDb ?? 0)) : 0;
      const linear = Math.pow(10, db / 20);
      this.makeupGain.gain.setTargetAtTime(linear, now, 0.04);
    }
  }

  public getGainReductionDb(): number {
    if (!this.compressor) return 0;
    return this.compressor.reduction ?? 0;
  }

  public setVolume(vol: number, muted = false): void {
    this.volume = Math.max(0, Math.min(1, vol));
    this.isMuted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(
        this.isMuted ? 0 : this.volume,
        this.ctx.currentTime,
        0.025
      );
    }
  }

  public triggerCrossfadeEnvelope(durationSec: number): void {
    if (!this.masterGain || !this.ctx || durationSec <= 0) return;
    const now = this.ctx.currentTime;
    const target = this.isMuted ? 0 : this.volume;
    const fade = Math.min(1.6, durationSec * 0.35);
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setValueAtTime(Math.max(0.01, target * 0.18), now);
    this.masterGain.gain.linearRampToValueAtTime(target, now + fade);
  }

  public startSynth(preset: SynthPreset, playbackRate = 1): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.sourceBus) return;

    this.stopSynth();
    this.activeSynth = preset;
    this.isPlayingSynth = true;
    const stepMs = Math.max(240, Math.round(60_000 / Math.max(50, preset.bpm) / playbackRate));

    this.playSynthStep();
    this.synthTimer = window.setInterval(() => {
      if (!this.isPlayingSynth) return;
      this.playSynthStep();
    }, stepMs);
  }

  public stopSynth(): void {
    this.isPlayingSynth = false;
    if (this.synthTimer) {
      window.clearInterval(this.synthTimer);
      this.synthTimer = null;
    }
  }

  private playSynthStep(): void {
    const ctx = this.ctx;
    const bus = this.sourceBus;
    const preset = this.activeSynth;
    if (!ctx || !bus || !preset || ctx.state !== 'running') return;

    const now = ctx.currentTime;
    const step = this.synthStep++;
    const barStep = step % 4;
    const chordIdx = Math.floor(step / 4) % preset.chords.length;
    const chord = preset.chords[chordIdx];
    const beatDur = 60 / Math.max(50, preset.bpm);

    if (barStep === 0) {
      chord.forEach((semi, voiceIdx) => {
        const osc = ctx.createOscillator();
        const lp = ctx.createBiquadFilter();
        const gain = ctx.createGain();
        osc.type = preset.waveform;
        osc.frequency.value = midiToFreq(preset.rootMidi + semi);
        osc.detune.value = (voiceIdx - 1.5) * 4;
        lp.type = 'lowpass';
        lp.frequency.value = 420 + (1 - preset.padWarmth) * 1900;
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.exponentialRampToValueAtTime(0.065 / Math.max(1, chord.length * 0.6), now + 0.18);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + beatDur * 4.1);
        osc.connect(lp);
        lp.connect(gain);
        gain.connect(bus);
        osc.start(now);
        osc.stop(now + beatDur * 4.2);
      });
    }
  }

  public getFrequencyData(): Uint8Array {
    if (this.analyser) {
      this.analyser.getByteFrequencyData(this.freqData);
      return this.freqData;
    }
    return this.freqData;
  }

  public isAudioActive(): boolean {
    return this.isPlayingSynth || this.ctx?.state === 'running';
  }

  public destroy(): void {
    this.stopSynth();
    try {
      this.orbitLfo?.stop();
    } catch {
      // ignore
    }
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}

export const audioEngine = new CadenceAudioEngine();
