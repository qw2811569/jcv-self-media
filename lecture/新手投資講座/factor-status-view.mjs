import fs from 'node:fs';
import path from 'node:path';
import { scoreDirections } from '../../stock-reports/2026-09-15-wave-candidates/corpus/market-wide/pipeline/score-engine.mjs';
import { renderScoreOverview } from '../../stock-reports/2026-09-15-wave-candidates/corpus/market-wide/pipeline/score-view.mjs';

import { renderResearchCoverage } from '../../stock-reports/2026-09-15-wave-candidates/corpus/market-wide/pipeline/research-coverage-view.mjs';

export const scoreInputPath = path.resolve(import.meta.dirname, '../../stock-reports/2026-09-15-wave-candidates/corpus/market-wide/pipeline/direction-score-inputs.json');
export const factorStatusPath = scoreInputPath;

export function factorStatusHTML() {
  const scored = scoreDirections(JSON.parse(fs.readFileSync(scoreInputPath, 'utf8')));
  if (scored.length !== 20) throw new Error(`R68 score input must contain 20 directions, got ${scored.length}`);
  return renderScoreOverview(scored) + renderResearchCoverage();
}
