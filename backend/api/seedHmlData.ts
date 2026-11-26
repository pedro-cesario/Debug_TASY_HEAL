import { buildSimulatedEventsForScenario } from '../data/tasyHmlFixtures.js';
import { refreshCatalog } from '../discovery/catalogDiscovery.js';
import { buildCausalTrace } from '../explainer/causalGraphBuilder.js';
import {
  getStorageCounts,
  insertHttpEvent,
  insertSqlEvent,
  saveCapture,
} from '../storage/sqlite.js';

export async function seedInitialHmlDataIfEmpty(): Promise<void> {
  const counts = getStorageCounts();
  if (counts.catalogObjects === 0) {
    await refreshCatalog('TASY');
  }
  if (counts.savedCaptures > 0 || counts.savedTraces > 0) {
    return;
  }

  const now = Date.now();

  // 1. Cenário A: Fechamento Conta Convênio UNIMED (Bloqueio Regra #402)
  const capA = 'cap_hml_conta_convenio';
  const simA = buildSimulatedEventsForScenario(capA, 'CONTA_CONVENIO_BLOQUEIO');
  saveCapture({
    captureId: capA,
    title: 'Fechamento conta convênio UNIMED (12) · Atendimento 984512',
    status: 'STOPPED',
    startedAt: new Date(now - 3600_000).toISOString(),
    stoppedAt: new Date(now - 3592_000).toISOString(),
    enableProxyCapture: true,
    enableTasyNativeTrace: true,
    enableDbmsMonitor: false,
    pollingIntervalMs: 500,
    oracleTargets: [{ sid: 412, serial: 28941, username: 'TASY', module: 'WTASY - Faturamento' }],
    tags: ['F-6001', 'UNIMED', 'BLOQUEIO'],
    notes: 'Erro ORA-20102 ao tentar fechar conta sem guia principal no Estab 1 / Perfil 12.',
    httpCount: simA.httpEvents.length,
    sqlCount: simA.sqlEvents.length,
    warningCount: 2,
    linkedTraceId: 'trace_conta_convenio_block',
  });
  simA.httpEvents.forEach(insertHttpEvent);
  simA.sqlEvents.forEach(insertSqlEvent);

  await buildCausalTrace({
    fixedTraceId: 'trace_conta_convenio_block',
    title: 'Cenário A · Fechamento Conta Convênio 12 (Bloqueio Regra #402)',
    captureId: capA,
    cdFuncao: 6001,
    objectName: 'FECHAR_CONTA_PACIENTE',
    context: {
      CD_ESTABELECIMENTO: 1,
      CD_PERFIL: 12,
      CD_CONVENIO: 12,
      CD_SETOR_ATENDIMENTO: 4,
      IE_TIPO_ATENDIMENTO: 1,
      NR_ATENDIMENTO: 984512,
      NR_INTERNO_CONTA: 441209,
      NM_USUARIO: 'adm',
    },
  });

  // 2. Cenário B: Fechamento Conta SUS/AIH (Aprovado no Estab 2 / Perfil 19)
  const capB = 'cap_hml_conta_sus';
  const simB = buildSimulatedEventsForScenario(capB, 'CONTA_SUS_APROVADA');
  saveCapture({
    captureId: capB,
    title: 'Fechamento conta SUS/AIH (1) · Atendimento 984515',
    status: 'STOPPED',
    startedAt: new Date(now - 2400_000).toISOString(),
    stoppedAt: new Date(now - 2395_000).toISOString(),
    enableProxyCapture: true,
    enableTasyNativeTrace: false,
    enableDbmsMonitor: false,
    pollingIntervalMs: 500,
    oracleTargets: [{ sid: 412, serial: 28941, username: 'TASY', module: 'WTASY - Faturamento' }],
    tags: ['F-6001', 'SUS', 'APROVADO'],
    notes: 'Fechamento concluído sem exigência de guia no Estab 2 / Perfil 19.',
    httpCount: simB.httpEvents.length,
    sqlCount: simB.sqlEvents.length,
    warningCount: 1,
    linkedTraceId: 'trace_conta_sus_ok',
  });
  simB.httpEvents.forEach(insertHttpEvent);
  simB.sqlEvents.forEach(insertSqlEvent);

  await buildCausalTrace({
    fixedTraceId: 'trace_conta_sus_ok',
    title: 'Cenário B · Fechamento Conta SUS 1 (Aprovado Estab 2)',
    captureId: capB,
    cdFuncao: 6001,
    objectName: 'FECHAR_CONTA_PACIENTE',
    context: {
      CD_ESTABELECIMENTO: 2,
      CD_PERFIL: 19,
      CD_CONVENIO: 1,
      CD_SETOR_ATENDIMENTO: 4,
      IE_TIPO_ATENDIMENTO: 1,
      NR_ATENDIMENTO: 984515,
      NR_INTERNO_CONTA: 441299,
      NM_USUARIO: 'coord.sus',
    },
  });

  // 3. Cenário C: Geração de Razão Contábil GTT W_CTB_RAZAO (Retorno Vazio)
  const capC = 'cap_hml_ctb_razao';
  const simC = buildSimulatedEventsForScenario(capC, 'CTB_RAZAO_GTT');
  saveCapture({
    captureId: capC,
    title: 'Geração de Razão Contábil W_CTB_RAZAO · Função 4120',
    status: 'STOPPED',
    startedAt: new Date(now - 1200_000).toISOString(),
    stoppedAt: new Date(now - 1190_000).toISOString(),
    enableProxyCapture: true,
    enableTasyNativeTrace: true,
    enableDbmsMonitor: false,
    pollingIntervalMs: 500,
    oracleTargets: [{ sid: 518, serial: 14092, username: 'TASY', module: 'WTASY - Contabilidade' }],
    tags: ['F-4120', 'GTT', 'EMPTY_RESULT'],
    notes: 'Relatório retorna 0 linhas após job LongRunning; investigar GTT SYS$SESSION e NM_USUARIO.',
    httpCount: simC.httpEvents.length,
    sqlCount: simC.sqlEvents.length,
    warningCount: 2,
    linkedTraceId: 'trace_ctb_gtt_empty',
  });
  simC.httpEvents.forEach(insertHttpEvent);
  simC.sqlEvents.forEach(insertSqlEvent);

  await buildCausalTrace({
    fixedTraceId: 'trace_ctb_gtt_empty',
    title: 'Cenário C · Razão Contábil W_CTB_RAZAO (0 linhas por GTT)',
    captureId: capC,
    cdFuncao: 4120,
    objectName: 'CTB_GERAR_RAZAO',
    context: {
      CD_ESTABELECIMENTO: 1,
      CD_PERFIL: 28,
      NM_USUARIO: 'contab_heal',
    },
  });
}
