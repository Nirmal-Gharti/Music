import { useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  CheckCircle2,
  Circle,
  Code2,
  Copy,
  Layers,
} from 'lucide-react';
import {
  ARCHITECTURE_LAYERS,
  ASCII_ARCHITECTURE_DIAGRAM,
  CONCEPTUAL_DATA_MODELS,
  DESIGN_TRADEOFFS,
  FLOW_WALKTHROUGHS,
  ROADMAP_PHASES,
  WIREFRAME_SCREENS,
} from '../data/blueprintData';
import { MODULAR_SOURCES } from '../sources/sourceRegistry';
import { useApp } from '../context/AppContext';

type BlueprintTab = 'architecture' | 'wireframes' | 'models' | 'roadmap' | 'flows';

export function BlueprintView() {
  const { completedMilestones, toggleMilestone, setActiveTab, pushToast } = useApp();
  const [tab, setTab] = useState<BlueprintTab>('architecture');
  const [selectedLayerId, setSelectedLayerId] = useState(ARCHITECTURE_LAYERS[0].id);
  const [showAscii, setShowAscii] = useState(false);
  const [activeFlowId, setActiveFlowId] = useState(FLOW_WALKTHROUGHS[0].id);
  const [flowStep, setFlowStep] = useState(0);
  const [stateShowcase, setStateShowcase] = useState<'empty' | 'loading' | 'error'>('empty');

  const selectedLayer =
    ARCHITECTURE_LAYERS.find((l) => l.id === selectedLayerId) ?? ARCHITECTURE_LAYERS[0];
  const activeFlow =
    FLOW_WALKTHROUGHS.find((f) => f.id === activeFlowId) ?? FLOW_WALKTHROUGHS[0];

  const totalMilestones = ROADMAP_PHASES.reduce((s, p) => s + p.milestones.length, 0);
  const doneCount = completedMilestones.length;

  return (
    <div className="space-y-8 pb-8">
      <div className="space-y-1">
        <h1 className="text-3xl font-display font-bold tracking-tight text-[var(--text-primary)]">
          System architecture &amp; blueprint
        </h1>
        <p className="text-sm text-[var(--text-secondary)]">
          Technology-agnostic architectural specification, wireframes, conceptual schemas, roadmap, and failure recovery flows.
        </p>
      </div>

      {/* Deliverable Navigation Tabs */}
      <div className="flex items-center gap-1 p-1 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] overflow-x-auto w-fit max-w-full">
        {([
          { id: 'architecture', label: 'Architecture' },
          { id: 'wireframes', label: 'Wireframes & Map' },
          { id: 'models', label: 'Data Models' },
          { id: 'roadmap', label: `Roadmap (${doneCount}/${totalMilestones})` },
          { id: 'flows', label: 'Flows & Edge Cases' },
        ] as const).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              tab === t.id
                ? 'bg-[var(--accent)] text-white'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* 1. Conceptual Architecture Diagram */}
      {tab === 'architecture' && (
        <div className="space-y-6">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-lg font-display font-semibold text-[var(--text-primary)] flex items-center gap-2">
              <Layers className="w-4 h-4 text-[var(--accent)]" />
              Five-layer modular diagram
            </h2>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowAscii((s) => !s)}
                className="px-3 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center gap-1.5 whitespace-nowrap"
              >
                <Code2 className="w-3.5 h-3.5" />
                {showAscii ? 'Interactive view' : 'Text / box diagram'}
              </button>
              {showAscii && (
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(ASCII_ARCHITECTURE_DIAGRAM).catch(() => {});
                    pushToast({ text: 'Copied ASCII architecture diagram' });
                  }}
                  className="px-3 py-1.5 rounded-lg bg-[var(--accent)] text-white text-xs font-medium flex items-center gap-1.5"
                >
                  <Copy className="w-3.5 h-3.5" />
                  Copy
                </button>
              )}
            </div>
          </div>

          {showAscii ? (
            <pre className="p-5 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs font-mono-num text-[var(--text-primary)] overflow-x-auto leading-relaxed">
              {ASCII_ARCHITECTURE_DIAGRAM}
            </pre>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-6 space-y-2">
                {ARCHITECTURE_LAYERS.map((layer, idx) => {
                  const active = layer.id === selectedLayer.id;
                  return (
                    <div key={layer.id}>
                      <button
                        type="button"
                        onClick={() => setSelectedLayerId(layer.id)}
                        className={`w-full p-4 rounded-xl border text-left transition-all ${
                          active
                            ? 'bg-[var(--accent-soft)] border-[var(--accent)]/60'
                            : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] hover:border-[var(--border-strong)]'
                        }`}
                      >
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="text-sm font-display font-semibold text-[var(--text-primary)]">
                            {layer.number}. {layer.title}
                          </span>
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: layer.accent }}
                          />
                        </div>
                        <p className="text-xs text-[var(--text-secondary)] mt-1">{layer.tagline}</p>
                      </button>
                      {idx < ARCHITECTURE_LAYERS.length - 1 && (
                        <div className="flex justify-center py-0.5 text-[var(--text-muted)]" aria-hidden="true">
                          <ArrowDown className="w-3.5 h-3.5" />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="lg:col-span-6 p-6 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-5 self-start">
                <div>
                  <p className="text-xs font-mono-num text-[var(--accent)]">
                    Layer {selectedLayer.number}
                  </p>
                  <h3 className="text-xl font-display font-bold text-[var(--text-primary)] mt-0.5">
                    {selectedLayer.title}
                  </h3>
                  <p className="text-xs text-[var(--text-secondary)] mt-1">{selectedLayer.tagline}</p>
                </div>

                <div className="space-y-2">
                  <p className="text-xs font-semibold text-[var(--text-primary)]">Responsibilities</p>
                  <ul className="space-y-1.5 text-xs text-[var(--text-secondary)] list-disc pl-4 leading-relaxed">
                    {selectedLayer.responsibilities.map((r) => (
                      <li key={r}>{r}</li>
                    ))}
                  </ul>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-[var(--border-subtle)] text-xs">
                  <div>
                    <p className="font-semibold text-[var(--text-primary)] mb-1">Inputs</p>
                    <p className="text-[var(--text-muted)] leading-relaxed">
                      {selectedLayer.inputs.join(' · ')}
                    </p>
                  </div>
                  <div>
                    <p className="font-semibold text-[var(--text-primary)] mb-1">Outputs</p>
                    <p className="text-[var(--text-muted)] leading-relaxed">
                      {selectedLayer.outputs.join(' · ')}
                    </p>
                  </div>
                </div>

                <div className="p-3.5 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs">
                  <p className="font-semibold text-[var(--text-primary)] mb-1">Resilience &amp; fallback contract</p>
                  <p className="text-[var(--text-secondary)] leading-relaxed">{selectedLayer.fallbackContract}</p>
                </div>
              </div>
            </div>
          )}

          {/* Player Core + Modular Sources Registry */}
          <div className="pt-4 space-y-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-base font-display font-semibold text-[var(--text-primary)]">
                Player Core + Modular Sources ({MODULAR_SOURCES.length} registered adapters)
              </h3>
              <span className="text-xs text-[var(--text-muted)]">
                Core UI, queue, 10-band DSP, LRCLIB lyrics &amp; IndexedDB storage stay independent of catalog providers
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {MODULAR_SOURCES.map((src) => (
                <div
                  key={src.id}
                  className="p-4 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-1.5"
                >
                  <p className="text-xs font-semibold text-[var(--text-primary)]">{src.name}</p>
                  <p className="text-[11px] text-[var(--accent)]">{src.defaultStatusText}</p>
                  <p className="text-xs text-[var(--text-secondary)] leading-relaxed">{src.tagline}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 2. Screen-by-Screen Wireframes & Navigation Map */}
      {tab === 'wireframes' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {WIREFRAME_SCREENS.map((screen) => (
            <div
              key={screen.name}
              className="p-5 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-base font-display font-semibold text-[var(--text-primary)]">
                  {screen.name}
                </h3>
                {screen.route !== 'player' && (
                  <button
                    type="button"
                    onClick={() =>
                      setActiveTab(
                        screen.route as 'home' | 'explore' | 'search' | 'downloads' | 'insights' | 'rooms'
                      )
                    }
                    className="text-xs font-medium text-[var(--accent)] hover:underline whitespace-nowrap"
                  >
                    Open screen
                  </button>
                )}
              </div>
              <p className="text-xs text-[var(--text-secondary)] leading-relaxed">{screen.layout}</p>
              <p className="text-xs text-[var(--text-muted)] pt-2 border-t border-[var(--border-subtle)]">
                Compact screen: {screen.mobileNote}
              </p>
            </div>
          ))}
        </div>
      )}

      {/* 3. Conceptual Data Models */}
      {tab === 'models' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {CONCEPTUAL_DATA_MODELS.map((model) => (
            <div
              key={model.id}
              className="p-5 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-3"
            >
              <div>
                <h3 className="text-base font-display font-bold text-[var(--text-primary)]">{model.name}</h3>
                <p className="text-xs text-[var(--text-secondary)] mt-0.5">{model.purpose}</p>
              </div>
              <div className="divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)] text-xs">
                {model.fields.map((f) => (
                  <div key={f.name} className="py-2 grid grid-cols-12 gap-2">
                    <span className="col-span-5 font-mono-num text-[var(--text-primary)] break-words">
                      {f.name}
                    </span>
                    <span className="col-span-2 text-[var(--accent)]">{f.type}</span>
                    <span className="col-span-5 text-[var(--text-muted)]">{f.note}</span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* 4. Phased Implementation Roadmap */}
      {tab === 'roadmap' && (
        <div className="space-y-4">
          <div className="p-4 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex items-center justify-between gap-4">
            <span className="text-xs text-[var(--text-secondary)]">
              Interactive delivery progress persisted on device
            </span>
            <span className="text-sm font-mono-num font-semibold text-[var(--accent)]">
              {Math.round((doneCount / Math.max(1, totalMilestones)) * 100)}% complete
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {ROADMAP_PHASES.map((phase) => (
              <div
                key={phase.id}
                className="p-5 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-4"
              >
                <div>
                  <p className="text-xs text-[var(--accent)] font-medium">{phase.phase}</p>
                  <h3 className="text-lg font-display font-bold text-[var(--text-primary)] mt-0.5">
                    {phase.title}
                  </h3>
                  <p className="text-xs text-[var(--text-secondary)] mt-1">{phase.goal}</p>
                </div>
                <div className="space-y-2">
                  {phase.milestones.map((m) => {
                    const checked = completedMilestones.includes(m.id);
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => toggleMilestone(m.id)}
                        className="w-full flex items-start gap-2.5 text-left text-xs py-1.5 hover:opacity-90"
                      >
                        {checked ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                        ) : (
                          <Circle className="w-4 h-4 text-[var(--text-muted)] shrink-0 mt-0.5" />
                        )}
                        <span className={checked ? 'text-[var(--text-muted)] line-through' : 'text-[var(--text-primary)]'}>
                          {m.text}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 5. Key Flows, Trade-offs & State Gallery */}
      {tab === 'flows' && (
        <div className="space-y-8">
          {/* Interactive Flow Step-Through */}
          <section className="p-6 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-5">
            <div className="flex flex-wrap items-center gap-2">
              {FLOW_WALKTHROUGHS.map((flow) => (
                <button
                  key={flow.id}
                  type="button"
                  onClick={() => {
                    setActiveFlowId(flow.id);
                    setFlowStep(0);
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                    activeFlow.id === flow.id
                      ? 'bg-[var(--accent)] text-white'
                      : 'bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {flow.title}
                </button>
              ))}
            </div>

            <p className="text-xs text-[var(--text-secondary)]">{activeFlow.summary}</p>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {activeFlow.steps.map((s, idx) => {
                const isActive = idx === flowStep;
                const isDone = idx < flowStep;
                return (
                  <button
                    key={s.label}
                    type="button"
                    onClick={() => setFlowStep(idx)}
                    className={`p-4 rounded-xl border text-left transition-colors space-y-1.5 ${
                      isActive
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                        : isDone
                          ? 'border-emerald-500/35 bg-[var(--bg-canvas)]'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)]'
                    }`}
                  >
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-semibold text-[var(--text-primary)]">{s.label}</span>
                      <span className="text-[var(--accent)]">{s.stateTag}</span>
                    </div>
                    <p className="text-xs text-[var(--text-secondary)] leading-relaxed">{s.detail}</p>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Design Trade-Offs Table */}
          <section className="space-y-3">
            <h2 className="text-lg font-display font-semibold text-[var(--text-primary)]">
              Key architectural trade-offs
            </h2>
            <div className="divide-y divide-[var(--border-subtle)] rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] overflow-hidden">
              {DESIGN_TRADEOFFS.map((item) => (
                <div key={item.id} className="p-4 sm:p-5 grid grid-cols-1 lg:grid-cols-12 gap-3 text-xs">
                  <div className="lg:col-span-3 font-semibold text-[var(--text-primary)]">{item.topic}</div>
                  <div className="lg:col-span-3 text-[var(--text-secondary)]">Decision: {item.decision}</div>
                  <div className="lg:col-span-3 text-[var(--text-muted)]">Trade-off: {item.tradeOff}</div>
                  <div className="lg:col-span-3 text-emerald-500/90">Mitigation: {item.mitigation}</div>
                </div>
              ))}
            </div>
          </section>

          {/* Empty, Loading & Error States Preview */}
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-display font-semibold text-[var(--text-primary)]">
                Empty, loading &amp; error states
              </h2>
              <div className="flex items-center gap-1 p-1 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
                {(['empty', 'loading', 'error'] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setStateShowcase(s)}
                    className={`px-3 py-1 text-xs font-medium rounded-md capitalize ${
                      stateShowcase === s ? 'bg-[var(--accent)] text-white' : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>

            <div className="p-8 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
              {stateShowcase === 'empty' && (
                <div className="text-center space-y-2 max-w-sm mx-auto">
                  <p className="text-sm font-semibold text-[var(--text-primary)]">Your offline shelf is clear</p>
                  <p className="text-xs text-[var(--text-muted)]">
                    Download songs, videos, or entire playlists for uninterrupted travel playback.
                  </p>
                </div>
              )}
              {stateShowcase === 'loading' && (
                <div className="space-y-3 max-w-md mx-auto">
                  {[0, 1, 2].map((i) => (
                    <div key={i} className="flex items-center gap-3 animate-pulse">
                      <div className="w-11 h-11 rounded-lg bg-[var(--bg-elevated)]" />
                      <div className="flex-1 space-y-2">
                        <div className="h-3.5 w-2/3 rounded bg-[var(--bg-elevated)]" />
                        <div className="h-2.5 w-1/3 rounded bg-[var(--bg-elevated)]" />
                      </div>
                    </div>
                  ))}
                </div>
              )}
              {stateShowcase === 'error' && (
                <div className="flex items-start gap-3 max-w-md mx-auto text-left">
                  <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
                  <div className="space-y-1.5">
                    <p className="text-sm font-semibold text-[var(--text-primary)]">Primary stream unavailable</p>
                    <p className="text-xs text-[var(--text-secondary)]">
                      No blocking popup shown. Cadence automatically tries your fallback adapter or plays the cached copy seamlessly.
                    </p>
                  </div>
                </div>
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
