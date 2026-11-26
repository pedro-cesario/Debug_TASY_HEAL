import type { CapturedHttpEvent, CapturedSqlStatement } from '../../src/shared/types.js';

export interface CorrelationPair {
  httpId: string;
  sqlId: string;
  score: number;
  reasons: string[];
}

export function correlateHttpAndSql(
  httpEvents: CapturedHttpEvent[],
  sqlEvents: CapturedSqlStatement[]
): CorrelationPair[] {
  const pairs: CorrelationPair[] = [];

  for (const http of httpEvents) {
    const windowStart = http.timestampMs - 150;
    const windowEnd = http.timestampMs + http.durationMs + 300;
    const bodyText = JSON.stringify(http.requestBody ?? '').toUpperCase();

    for (const sql of sqlEvents) {
      let score = 0;
      const reasons: string[] = [];

      if (sql.timestampMs >= windowStart && sql.timestampMs <= windowEnd) {
        score += 45;
        reasons.push('Sobreposição na janela temporal HTTP [-150ms, +300ms]');
      }

      if (http.activeFeatureCode && sql.sqlWithBinds.includes(http.activeFeatureCode)) {
        score += 25;
        reasons.push(`Feature code ${http.activeFeatureCode} presente nos binds/SQL`);
      }

      if (sql.plsqlEntryObject && bodyText.includes(sql.plsqlEntryObject.replace('TASY.', '').toUpperCase())) {
        score += 25;
        reasons.push(`Objeto PL/SQL ${sql.plsqlEntryObject} referenciado no payload HTTP`);
      }

      for (const bind of sql.binds) {
        if (bind.valueString && bind.valueString.length >= 2 && bodyText.includes(bind.valueString.toUpperCase())) {
          score += 10;
          reasons.push(`Bind ${bind.name}=${bind.valueString} coincide com payload HTTP`);
          break;
        }
      }

      if (score >= 45) {
        pairs.push({
          httpId: http.id,
          sqlId: sql.id,
          score: Math.min(100, score),
          reasons,
        });
      }
    }
  }

  return pairs.sort((a, b) => b.score - a.score);
}
