import React, { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AlertTriangle, ChevronDown, ChevronUp, Info } from 'lucide-react';
import type { GradingRuleConfig } from '../types';
import { api } from '../lib/api';
import { KindTag, PageHeader, SectionCard } from './ui';

interface GradingRulesViewProps {
  rules: GradingRuleConfig[];
  activeRuleId: string;
  onRuleChanged: (ruleId: string, updated?: GradingRuleConfig) => void;
}

function normalPdf(z: number): number {
  return Math.round((Math.exp(-0.5 * z * z) / Math.sqrt(2 * Math.PI)) * 1000) / 10;
}

export function GradingRulesView({ rules, activeRuleId, onRuleChanged }: GradingRulesViewProps) {
  const activeRule = rules.find((r) => r.id === activeRuleId) ?? rules[0];
  const [showConfig, setShowConfig] = useState(false);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  // Bell curve visualization data (illustrative normal distribution)
  const bellCurveData = useMemo(() => {
    const pts: Array<{ z: string; density: number; band: string }> = [];
    for (let z = -3; z <= 3.01; z += 0.25) {
      const zr = Number(z.toFixed(2));
      const band =
        zr >= 1.5
          ? 'A+ (10)'
          : zr >= 0.9
            ? 'A (9)'
            : zr >= 0.3
              ? 'B+ (8)'
              : zr >= -0.3
                ? 'B (7)'
                : zr >= -0.8
                  ? 'C+ (6)'
                  : zr >= -1.2
                    ? 'C (5)'
                    : zr >= -1.6
                      ? 'D (3)'
                      : zr >= -2.0
                        ? 'E (2)'
                        : 'F (0)';
      pts.push({ z: `${zr >= 0 ? '+' : ''}${zr.toFixed(2)}σ`, density: normalPdf(zr), band });
    }
    return pts;
  }, []);

  async function handleSelectMode(ruleId: string) {
    setSaving(true);
    setMsg(null);
    try {
      await api.selectRule(ruleId);
      onRuleChanged(ruleId);
      setMsg('Active grading method updated. Expected grade sheets recalculated.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Rules of Grading"
        description="Plain-English guide explaining how this calculator estimates grades using the bell curve and previous university years' reference patterns."
      />

      {/* Strong calculator-only caution callout */}
      <div className="rounded-xl border border-gw-estimate/50 bg-gw-estimate-soft p-4 sm:p-5 flex gap-3 items-start">
        <AlertTriangle className="h-5 w-5 text-gw-estimate shrink-0 mt-0.5" />
        <div className="text-sm leading-relaxed">
          <p className="font-semibold text-gw-text">
            Important Notice: Calculator Estimates Only — NOT Official Results
          </p>
          <p className="mt-1 text-xs sm:text-sm text-gw-muted">
            All predicted grades, grade points, and SGPA shown in this app are{' '}
            <strong className="text-gw-text">unofficial estimates calculated for planning only</strong>.
            They are <strong className="text-gw-text">NOT</strong> original VVITU university results.
            Final grades depend on official VVITU exam valuation, class cohort performance, moderation, and university regulations.
          </p>
        </div>
      </div>

      {/* Bell curve visual explanation */}
      <SectionCard>
        <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
          <div>
            <h2 className="text-base font-semibold text-gw-text">
              How Bell-Curve (Relative) Grading Works
            </h2>
            <p className="text-xs text-gw-muted mt-1 max-w-2xl">
              In relative grading, your letter grade depends on how your score compares to the class average (μ) and spread (σ — standard deviation). Most students cluster around the middle of the bell curve, while top performers above +1.5σ earn the highest grade.
            </p>
          </div>
          <KindTag kind="neutral" label="Illustrative bell curve" />
        </div>

        <div className="h-64 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={bellCurveData} margin={{ top: 10, right: 28, left: -8, bottom: 4 }}>
              <defs>
                <linearGradient id="bellCoral" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#e07b67" stopOpacity={0.55} />
                  <stop offset="95%" stopColor="#e07b67" stopOpacity={0.05} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--gw-border)" />
              <XAxis dataKey="z" tick={{ fill: 'var(--gw-muted)', fontSize: 10 }} interval={3} />
              <YAxis tick={{ fill: 'var(--gw-muted)', fontSize: 10 }} unit="%" />
              <Tooltip
                contentStyle={{
                  backgroundColor: 'var(--gw-surface)',
                  border: '1px solid var(--gw-border-strong)',
                  borderRadius: 8,
                  fontSize: 12,
                  color: 'var(--gw-text)',
                }}
                formatter={(value: unknown, _name: unknown, props: { payload?: { band?: string } }) => [
                  `${value}% density · ${props.payload?.band ?? ''}`,
                  'Bell Curve',
                ]}
              />
              <Area
                type="monotone"
                dataKey="density"
                stroke="#e07b67"
                strokeWidth={2}
                fill="url(#bellCoral)"
                isAnimationActive={false}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>

        <div className="mt-4 grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <div className="rounded-lg border border-gw-border bg-gw-surface-2 p-3">
            <p className="font-semibold text-gw-text">1. Weighted Score (100 Total)</p>
            <p className="mt-1 text-gw-muted leading-relaxed">
              Regular: CAT-1 (45→15), CAT-2 (45→15), ABL (30/30 raw marks, no reduction), SEM (100→60) — scaled from 120 to 100%. Lab: Lab Internals (40/40) + SEM (100→60).
            </p>
          </div>
          <div className="rounded-lg border border-gw-border bg-gw-surface-2 p-3">
            <p className="font-semibold text-gw-text">2. Previous University Years' Reference</p>
            <p className="mt-1 text-gw-muted leading-relaxed">
              When real cohort data is unavailable, the calculator uses illustrative patterns modeled on previous university years' results to estimate cutoffs.
            </p>
          </div>
          <div className="rounded-lg border border-gw-border bg-gw-surface-2 p-3">
            <p className="font-semibold text-gw-text">3. SGPA Formula</p>
            <p className="mt-1 text-gw-muted leading-relaxed tabular-nums">
              SGPA = Σ (Grade Points × Subject Credits) ÷ Σ (Graded Credits).
            </p>
          </div>
        </div>
      </SectionCard>

      {/* Active Scale Table */}
      {activeRule && (
        <SectionCard className="p-0 overflow-hidden">
          <div className="px-5 py-4 border-b border-gw-border flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Info className="h-4 w-4 text-gw-accent shrink-0" />
              <h2 className="text-sm font-semibold text-gw-text">
                Active Grade Scale & Cutoffs (Illustrative)
              </h2>
            </div>
            <div className="flex items-center gap-2">
              {rules.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  disabled={saving}
                  onClick={() => handleSelectMode(r.id)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium border transition-colors whitespace-nowrap cursor-pointer ${
                    r.id === activeRuleId
                      ? 'bg-gw-accent text-white border-gw-accent'
                      : 'bg-gw-surface-2 text-gw-muted border-gw-border hover:text-gw-text'
                  }`}
                >
                  {r.mode === 'relative' ? 'Bell-Curve (Relative)' : 'Fixed Scale (Absolute)'}
                </button>
              ))}
            </div>
          </div>

          {msg && (
            <div className="px-5 py-2 bg-gw-actual-soft text-xs text-gw-actual border-b border-gw-border">
              {msg}
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="border-b border-gw-border bg-gw-surface-2">
                  <th className="py-2.5 px-5 text-[11px] font-semibold uppercase tracking-wider text-gw-muted">
                    Grade
                  </th>
                  <th className="py-2.5 px-4 text-[11px] font-semibold uppercase tracking-wider text-gw-muted text-center">
                    Grade Points
                  </th>
                  <th className="py-2.5 px-4 text-[11px] font-semibold uppercase tracking-wider text-gw-muted text-center">
                    Fixed Scale Cutoff
                  </th>
                  <th className="py-2.5 px-5 text-[11px] font-semibold uppercase tracking-wider text-gw-muted text-right">
                    Bell-Curve Z-Score
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gw-border text-sm">
                {activeRule.gradeBands.map((b) => (
                  <tr key={b.label} className="hover:bg-gw-surface-2/40">
                    <td className="py-2.5 px-5 font-semibold text-gw-text">{b.label}</td>
                    <td className="py-2.5 px-4 text-center tabular-nums text-gw-text">{b.gradePoint}</td>
                    <td className="py-2.5 px-4 text-center tabular-nums text-gw-muted">
                      {b.isPass ? `≥ ${b.minPercent}%` : `< ${activeRule.passRules.minTotalPercent}%`}
                    </td>
                    <td className="py-2.5 px-5 text-right tabular-nums text-gw-muted">
                      {b.isPass ? `≥ ${b.minZScore >= 0 ? '+' : ''}${b.minZScore.toFixed(1)}σ` : `< -2.0σ`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </SectionCard>
      )}

      {/* Collapsible Reviewer Details */}
      {activeRule && (
        <SectionCard className="p-0 overflow-hidden">
          <button
            type="button"
            onClick={() => setShowConfig((v) => !v)}
            className="w-full px-5 py-3.5 flex items-center justify-between text-left hover:bg-gw-surface-2 transition-colors cursor-pointer"
          >
            <span className="text-xs font-semibold text-gw-text">
              Regulation & Pass-Rule Details (For VVITU Faculty / Reviewers)
            </span>
            {showConfig ? (
              <ChevronUp className="h-4 w-4 text-gw-muted" />
            ) : (
              <ChevronDown className="h-4 w-4 text-gw-muted" />
            )}
          </button>
          {showConfig && (
            <div className="px-5 pb-4 pt-2 border-t border-gw-border grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs text-gw-muted">
              <div>
                <p className="font-medium text-gw-text">Min Internal Pass</p>
                <p className="tabular-nums mt-0.5">
                  {activeRule.passRules.minInternalPercent != null
                    ? `${activeRule.passRules.minInternalPercent}%`
                    : 'None'}
                </p>
              </div>
              <div>
                <p className="font-medium text-gw-text">Min End-Sem Pass</p>
                <p className="tabular-nums mt-0.5">
                  {activeRule.passRules.minSemPercent ?? 35}%
                </p>
              </div>
              <div>
                <p className="font-medium text-gw-text">Min Cohort Size (Relative)</p>
                <p className="tabular-nums mt-0.5">{activeRule.minCohortSize} students</p>
              </div>
              <div className="sm:col-span-3 pt-2 border-t border-gw-border">
                <p>{activeRule.disclaimer}</p>
              </div>
            </div>
          )}
        </SectionCard>
      )}
    </div>
  );
}
