export type RuntimeMode = 'ORACLE_LIVE' | 'HML_SIMULATED';

export interface CapabilityMatrix {
  allTables: boolean;
  allViews: boolean;
  allObjects: boolean;
  allSource: boolean;
  allDependencies: boolean;
  allArguments: boolean;
  allTriggers: boolean;
  allConstraints: boolean;
  vSession: boolean;
  vSql: boolean;
  vSqlBindCapture: boolean;
  vSqlPlan: boolean;
  vOpenCursor: boolean;
  vActiveSessionHistory: boolean;
  dbmsMonitor: boolean;
  explainPlan: boolean;
}

export interface HealthStatus {
  status: 'OK' | 'DEGRADED';
  mode: RuntimeMode;
  oracle: {
    connected: boolean;
    thickMode: boolean;
    connectStringMasked: string;
    latencyMs: number;
    moduleTag: string;
    message: string;
  };
  tasyAppServer: {
    url: string;
    reachable: boolean;
    version: string;
    clients: string[];
    authenticatedUser: string | null;
    crsfActive: boolean;
    traceActive: boolean;
    cdEstabelecimento: number;
    cdPerfil: number;
  };
  sqlite: {
    ok: boolean;
    savedCaptures: number;
    savedTraces: number;
    catalogObjects: number;
  };
  safeReadOnly: boolean;
}

export type CatalogCategory =
  | 'RULE_TABLE'
  | 'PARAM_TABLE'
  | 'FUNCTION_META'
  | 'LOG_AUDIT'
  | 'GTT_TEMP'
  | 'PLSQL_OBJECT'
  | 'VIEW'
  | 'INVALID_OBJECT';

export interface CatalogColumnInfo {
  columnName: string;
  dataType: string;
  nullable: boolean;
  isContextKey: boolean;
  comments?: string;
}

export interface CatalogConstraintInfo {
  constraintName: string;
  constraintType: 'P' | 'R' | 'U' | 'C';
  columns: string[];
  rTableName?: string;
}

export interface CatalogObject {
  owner: string;
  objectName: string;
  objectType: 'TABLE' | 'VIEW' | 'PROCEDURE' | 'FUNCTION' | 'PACKAGE' | 'PACKAGE BODY' | 'TRIGGER';
  category: CatalogCategory;
  status: 'VALID' | 'INVALID';
  temporary?: 'Y' | 'N';
  duration?: 'SYS$SESSION' | 'SYS$TRANSACTION' | null;
  cdFuncaoRelacionada?: number;
  description?: string;
  contextKeys: string[];
  columns?: CatalogColumnInfo[];
  constraints?: CatalogConstraintInfo[];
  triggers?: PlsqlTriggerInfo[];
}

export interface CatalogSummary {
  totalObjects: number;
  lastRefreshedAt: string;
  counts: Record<CatalogCategory, number>;
  objects: CatalogObject[];
}

export interface OracleSessionInfo {
  sid: number;
  serial: number;
  username: string;
  osuser: string;
  machine: string;
  program: string;
  module: string;
  action: string;
  clientIdentifier: string;
  status: 'ACTIVE' | 'INACTIVE';
  sqlId: string | null;
  prevSqlId: string | null;
  event: string;
  logonTime: string;
  lastCallEt: number;
}

export interface SqlBindVariable {
  name: string;
  position: number;
  datatypeString: string;
  valueString: string;
  lastCaptured: string;
}

export interface SqlPlanStep {
  id: number;
  parentId: number | null;
  operation: string;
  options?: string;
  objectName?: string;
  cost: number;
  cardinality: number;
  accessPredicates?: string;
  filterPredicates?: string;
  isFullScanAlert?: boolean;
}

export interface CapturedSqlStatement {
  id: string;
  captureId: string;
  sqlId: string;
  childNumber: number;
  timestampMs: number;
  elapsedTimeMs: number;
  cpuTimeMs: number;
  bufferGets: number;
  rowsProcessed: number;
  executions: number;
  parsingSchemaName: string;
  plsqlEntryObject?: string;
  plsqlObject?: string;
  sqlFulltext: string;
  sqlWithBinds: string;
  binds: SqlBindVariable[];
  plan: SqlPlanStep[];
  correlatedHttpId?: string;
  correlationScore?: number;
  warnings: string[];
}

export interface CapturedHttpEvent {
  id: string;
  captureId: string;
  timestampStart: string;
  timestampEnd: string;
  timestampMs: number;
  durationMs: number;
  method: string;
  url: string;
  serviceName: string;
  methodName: string;
  activeFeatureCode?: string;
  featureRoute?: string;
  statusCode: number;
  isLongRunning?: boolean;
  isBusinessRuleBlock?: boolean;
  businessRuleMessage?: string;
  businessRuleCode?: string;
  requestHeaders: Record<string, string>;
  requestBody: unknown;
  parsedTasyParams?: Array<{ index: number; tipo: string; valor: unknown }>;
  responseBody: unknown;
  correlatedSqlIds: string[];
  correlationScore: number;
}

export interface CaptureSession {
  captureId: string;
  title: string;
  status: 'RECORDING' | 'STOPPED';
  startedAt: string;
  stoppedAt?: string;
  enableProxyCapture: boolean;
  enableTasyNativeTrace: boolean;
  enableDbmsMonitor: boolean;
  pollingIntervalMs: number;
  oracleTargets: Array<{ sid?: number; serial?: number; username?: string; machine?: string; module?: string }>;
  tags: string[];
  notes: string;
  httpCount: number;
  sqlCount: number;
  warningCount: number;
  linkedTraceId?: string;
}

export interface LiveTraceMessage {
  type: 'INIT_SYNC' | 'HTTP_EVENT' | 'SQL_EVENT' | 'PLSQL_FRAME' | 'CORRELATION_MATCH' | 'WARNING' | 'CAPTURE_STATUS';
  captureId: string;
  timestamp: string;
  payload: unknown;
}

export interface PlsqlStructuralAnnotation {
  line: number;
  kind: 'DECISION_BRANCH' | 'PARAMETER_READ' | 'RULE_QUERY' | 'CURSOR' | 'DYNAMIC_SQL' | 'GTT_TRAP' | 'USER_CONTEXT';
  summary: string;
  detail: string;
  severity: 'INFO' | 'WARNING' | 'CRITICAL';
}

export interface PlsqlArgument {
  argumentName: string;
  position: number;
  inOut: 'IN' | 'OUT' | 'IN/OUT';
  dataType: string;
  defaultValue?: string;
}

export interface PlsqlTriggerInfo {
  owner: string;
  triggerName: string;
  tableName: string;
  triggeringEvent: string;
  triggerType: string;
  status: 'ENABLED' | 'DISABLED';
  bodySnippet: string;
}

export interface PlsqlDependencyNode {
  owner: string;
  name: string;
  type: 'PROCEDURE' | 'FUNCTION' | 'PACKAGE' | 'PACKAGE BODY' | 'VIEW' | 'TABLE' | 'TRIGGER';
  status: 'VALID' | 'INVALID';
  depth: number;
  isGtt?: boolean;
  children: PlsqlDependencyNode[];
}

export interface AnalyzedPlsqlObject {
  owner: string;
  objectName: string;
  objectType: string;
  status: 'VALID' | 'INVALID';
  sourceLines: string[];
  arguments: PlsqlArgument[];
  annotations: PlsqlStructuralAnnotation[];
  dependencies: PlsqlDependencyNode;
  triggersTouched: PlsqlTriggerInfo[];
  viewsExpanded: Array<{ viewName: string; sqlText: string }>;
  tablesRead: string[];
  tablesWritten: string[];
  gttWarnings: string[];
  dynamicSqlDetected: boolean;
  userContextDependencies: string[];
  invalidDependencies: string[];
}

export interface SourceSearchHit {
  owner: string;
  objectName: string;
  objectType: string;
  status: 'VALID' | 'INVALID';
  line: number;
  lineText: string;
  contextBefore: string[];
  contextAfter: string[];
}

export interface ParameterLevelValue {
  level: 'GLOBAL' | 'EMPRESA' | 'ESTABELECIMENTO' | 'PERFIL' | 'USUARIO';
  scopeLabel: string;
  scopeId: string;
  value: string;
  updatedAt?: string;
  updatedBy?: string;
  isWinner: boolean;
}

export interface ParameterResolution {
  nrSequencia: number;
  cdParametro: string;
  cdFuncao: number;
  dsParametro: string;
  sourceTable: string;
  effectiveValue: string;
  winningLevel: 'GLOBAL' | 'EMPRESA' | 'ESTABELECIMENTO' | 'PERFIL' | 'USUARIO';
  winningScopeLabel: string;
  defaultValue: string;
  isOverridden: boolean;
  overrideStack: ParameterLevelValue[];
  referencedInObjects: string[];
}

export interface RuleCriterionCheck {
  columnName: string;
  label: string;
  operator: 'EQUALS' | 'WILDCARD' | 'RANGE' | 'DATE_WINDOW' | 'IN_LIST' | 'FLAG';
  configuredValue: string;
  actualValue: string;
  status: 'MATCH' | 'WILDCARD' | 'FAIL';
  reason: string;
}

export interface RuleEvaluation {
  ruleId: string;
  ruleTable: string;
  ruleName: string;
  priorityOrder: number;
  status: 'APPLIED' | 'MATCHED_OVERRIDDEN' | 'REJECTED' | 'INACTIVE_OR_EXPIRED';
  summaryReason: string;
  vigenciaInicio?: string;
  vigenciaFim?: string;
  situacao: 'A' | 'I';
  actionOrResult: string;
  criteria: RuleCriterionCheck[];
}

export interface CausalNode {
  id: string;
  type:
    | 'HTTP_REQUEST'
    | 'FUNCTION'
    | 'PARAMETER'
    | 'RULE'
    | 'PROCEDURE'
    | 'TRIGGER'
    | 'VIEW'
    | 'SQL'
    | 'GTT'
    | 'DECISION_BRANCH'
    | 'RESULT'
    | 'WARNING';
  label: string;
  subtitle?: string;
  status: 'APPLIED' | 'REJECTED' | 'OVERRIDDEN' | 'EXECUTED' | 'ERROR' | 'WARNING';
  sourceRef?: {
    owner: string;
    objectName: string;
    objectType: string;
    lineStart?: number;
    lineEnd?: number;
  };
  timing?: { startMs: number; durationMs: number };
  details: Record<string, unknown>;
}

export interface CausalEdge {
  from: string;
  to: string;
  relation:
    | 'TRIGGERS'
    | 'READS_PARAM'
    | 'EVALUATES_RULE'
    | 'CALLS'
    | 'EXECUTES_SQL'
    | 'POPULATES_GTT'
    | 'PRODUCED'
    | 'BLOCKED_BY';
  label?: string;
}

export interface CausalStep {
  order: number;
  nodeId: string;
  category: 'ENTRADA' | 'PARAMETRO' | 'PLSQL' | 'REGRA' | 'SQL_DADOS' | 'RESULTADO' | 'ALERTA';
  title: string;
  explanation: string;
  evidence: Record<string, unknown>;
}

export interface CausalTrace {
  traceId: string;
  title: string;
  createdAt: string;
  mode: 'LIVE_CAPTURE' | 'ORACLE_SESSION' | 'STATIC_AND_CONTEXT' | 'REPLAY';
  captureId?: string;
  tags: string[];
  notes: string;
  context: Record<string, unknown>;
  summary: {
    outcomeType: 'SUCCESS' | 'BUSINESS_RULE_BLOCK' | 'EMPTY_RESULT' | 'ERROR' | 'STATIC_MAP';
    headline: string;
    totalHttpCalls: number;
    totalSqlStatements: number;
    totalProcedures: number;
    totalParametersEvaluated: number;
    totalRulesEvaluated: number;
    appliedRulesCount: number;
    warnings: string[];
  };
  nodes: CausalNode[];
  edges: CausalEdge[];
  steps: CausalStep[];
  parameters: ParameterResolution[];
  rules: RuleEvaluation[];
  sqlStatements: CapturedSqlStatement[];
  httpEvents: CapturedHttpEvent[];
  plsqlObjects: AnalyzedPlsqlObject[];
}

export interface CausalDiff {
  traceIdA: string;
  traceIdB: string;
  titleA: string;
  titleB: string;
  outcomeA: string;
  outcomeB: string;
  summaryCounts: {
    parameterDiffs: number;
    ruleDiffs: number;
    sqlDiffs: number;
    branchDiffs: number;
  };
  parameterDiffs: Array<{
    cdParametro: string;
    dsParametro: string;
    cdFuncao: number;
    valueA: string;
    levelA: string;
    valueB: string;
    levelB: string;
    impactNote: string;
  }>;
  ruleDiffs: Array<{
    ruleId: string;
    ruleTable: string;
    ruleName: string;
    statusA: RuleEvaluation['status'] | 'ABSENT';
    statusB: RuleEvaluation['status'] | 'ABSENT';
    divergingCriteria: Array<{
      columnName: string;
      actualA: string;
      statusA: string;
      actualB: string;
      statusB: string;
    }>;
  }>;
  sqlDiffs: Array<{
    sqlId: string;
    summary: string;
    presence: 'ONLY_A' | 'ONLY_B' | 'BOTH_CHANGED';
    rowsA: number | null;
    rowsB: number | null;
    elapsedA: number | null;
    elapsedB: number | null;
    bindDifferences: Array<{ name: string; valueA: string; valueB: string }>;
  }>;
  branchDiffs: Array<{
    objectName: string;
    line: number;
    condition: string;
    pathA: string;
    pathB: string;
  }>;
  payloadA: string;
  payloadB: string;
}

export interface SelectPreviewResult {
  executedSql: string;
  rowCount: number;
  truncatedAt200: boolean;
  durationMs: number;
  columns: string[];
  rows: Array<Record<string, unknown>>;
  explainPlan: SqlPlanStep[];
  mode: RuntimeMode;
}
