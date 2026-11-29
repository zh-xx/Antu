// @ts-check
// ============================================================
//  src/renderers/procedure/flow/FlowDock.jsx — the flowchart's control capsule
//
//  The controls are the ones listed in spec/procedure/schema-draft.md §6.2, in the four shapes
//  of docs/fact/rendering.md §4.2 (no new shapes invented):
//    condition labels / node detail / main line / states / stage bands / rules   independent switches → chips
//    orientation, link style (straight / curved)                                 exclusive options → segmented
//    language, print, export image                                               shared with every dock (shell/DockParts.jsx)
//  The stage-band and rule switches only appear when the data has stages / rules: a switch
//  that can change nothing is noise. The ELK / Mainline trial switch lives in the label-card
//  About panel (not this capsule): the dock stays the everyday reading controls.
// ============================================================

import { useLang } from '../../../shell/LangContext.jsx'
import { DockExportButton, DockLangSwitch, DockResetButton, DockSegmented } from '../../../shell/DockParts.jsx'
import { DockTraceButton } from '../../../shell/TracePanel.jsx'

/** The switches, in display order. Message keys are stored and resolved per language on use. */
const SWITCHES = [
  ['conditions', 'flow.conditions'],
  ['detail', 'flow.detail'],
  ['mainLine', 'flow.mainLine'],
  ['states', 'flow.states'],
  ['stages', 'flow.stages'],
  ['rules', 'flow.rules'],
]

const ORIENTATIONS = [
  ['vertical', 'dock.vertical'],
  ['horizontal', 'dock.horizontal'],
]

const LINK_STYLES = [
  ['straight', 'flow.linkStraight'],
  ['curved', 'flow.linkCurved'],
]

/**
 * @typedef {{
 *   active: boolean,
 *   canStart: boolean,
 *   step?: { index: number, total: number, label: string, detail?: string, stageLabel?: string } | null,
 *   onToggle: () => void,
 *   onPrev: () => void,
 *   onNext: () => void,
 *   onExit: () => void,
 * }} WalkthroughControl
 * @param {{
 *   fields?: Record<string, unknown>,
 *   onToggleField: (key: string, value: boolean) => void,
 *   hasStages?: boolean,
 *   hasRules?: boolean,
 *   orientation?: string,
 *   onToggleOrientation: (next: string) => void,
 *   linkStyle?: string,
 *   onToggleLinkStyle: (next: string) => void,
 *   locked?: Record<string, unknown>,
 *   walkthrough?: WalkthroughControl,
 *   exporting?: boolean,
 *   onExport: () => void,
 * }} props
 */
export default function FlowDock({
  fields = {},
  onToggleField,
  hasStages = false,
  hasRules = false,
  orientation = 'vertical',
  onToggleOrientation,
  linkStyle = 'straight',
  onToggleLinkStyle,
  locked = {},
  walkthrough,
  exporting = false,
  onExport,
}) {
  const { t } = useLang()

  return (
    <div className="antu-dock">
      {walkthrough?.active && walkthrough.step && (
        <div className="antu-walkbar" role="region" aria-label={t('flow.walkthrough')}>
          <span className="antu-walkbar-idx">
            {String(walkthrough.step.index + 1).padStart(2, '0')} / {String(walkthrough.step.total).padStart(2, '0')}
          </span>
          {walkthrough.step.stageLabel && <span className="antu-walkbar-stage">{walkthrough.step.stageLabel}</span>}
          <span className="antu-walkbar-title" title={walkthrough.step.label}>{walkthrough.step.label}</span>
          <div className="antu-walkbar-actions">
            <button
              className="antu-dock-chip"
              onClick={walkthrough.onPrev}
              disabled={walkthrough.step.index <= 0}
              title={t('flow.walkPrev')}
              aria-label={t('flow.walkPrev')}
            >
              ←
            </button>
            <button
              className="antu-dock-chip"
              onClick={walkthrough.onNext}
              disabled={walkthrough.step.index >= walkthrough.step.total - 1}
              title={t('flow.walkNext')}
              aria-label={t('flow.walkNext')}
            >
              →
            </button>
            <button
              className="antu-dock-chip"
              onClick={walkthrough.onExit}
              title={t('flow.walkExit')}
              aria-label={t('flow.walkExit')}
            >
              ×
            </button>
          </div>
        </div>
      )}
      <div className="antu-dock-bar">
        {SWITCHES.filter(([key]) => !locked[key] && (key !== 'stages' || hasStages) && (key !== 'rules' || hasRules)).map(([key, label]) => (
          <button
            key={key}
            className={`antu-dock-chip${fields[key] ? ' is-on' : ''}`}
            onClick={() => onToggleField(key, !fields[key])}
          >
            {t(label)}
          </button>
        ))}

        {walkthrough?.canStart && (
          <button
            className={`antu-dock-chip${walkthrough.active ? ' is-on' : ''}`}
            onClick={walkthrough.onToggle}
          >
            {t('flow.walkthrough')}
          </button>
        )}

        <span className="antu-dock-sep" />

        {/* A locked orientation or style has no control at all (issue 200) */}
        {!locked.orientation && <DockSegmented options={ORIENTATIONS} value={orientation} onChange={onToggleOrientation} />}

        {!locked.linkStyle && <DockSegmented options={LINK_STYLES} value={linkStyle} onChange={onToggleLinkStyle} title={t('flow.linkStyle')} />}

        <span className="antu-dock-sep" />

        <DockLangSwitch />
        <DockTraceButton />

        {/* Set off by a divider: everything before is a "how to look at it" switch, this is the only action */}
        <span className="antu-dock-sep" />

        <DockExportButton exporting={exporting} onExport={onExport} />

        <DockResetButton />
      </div>
    </div>
  )
}
