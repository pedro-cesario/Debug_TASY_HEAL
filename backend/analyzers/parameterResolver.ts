import type { ParameterLevelValue, ParameterResolution } from '../../src/shared/types.js';
import { HML_PARAMETERS } from '../data/tasyHmlFixtures.js';

export interface ParameterResolveInput {
  cdFuncao?: number;
  nrSeqParametro?: number;
  filtro?: string;
  context?: {
    cdEstabelecimento?: number;
    cdEmpresa?: number;
    cdPerfil?: number;
    nmUsuario?: string;
  };
}

const LEVEL_PRIORITY: Record<ParameterLevelValue['level'], number> = {
  GLOBAL: 1,
  EMPRESA: 2,
  ESTABELECIMENTO: 3,
  PERFIL: 4,
  USUARIO: 5,
};

export function resolveTasyParameters(input: ParameterResolveInput): ParameterResolution[] {
  const ctx = input.context ?? {};
  const filtro = input.filtro?.trim().toLowerCase() ?? '';

  const candidates = HML_PARAMETERS.filter((p) => {
    if (input.cdFuncao && p.cdFuncao !== input.cdFuncao) {
      return false;
    }
    if (input.nrSeqParametro && p.nrSequencia !== input.nrSeqParametro) {
      return false;
    }
    if (filtro) {
      return (
        p.cdParametro.toLowerCase().includes(filtro) ||
        p.dsParametro.toLowerCase().includes(filtro) ||
        String(p.nrSequencia).includes(filtro) ||
        String(p.cdFuncao).includes(filtro)
      );
    }
    return true;
  });

  return candidates.map((param) => {
    const applicable = param.levels.filter((lvl) => {
      if (lvl.level === 'GLOBAL') return true;
      if (lvl.level === 'EMPRESA') return ctx.cdEmpresa !== undefined && String(ctx.cdEmpresa) === lvl.scopeId;
      if (lvl.level === 'ESTABELECIMENTO')
        return ctx.cdEstabelecimento !== undefined && String(ctx.cdEstabelecimento) === lvl.scopeId;
      if (lvl.level === 'PERFIL') return ctx.cdPerfil !== undefined && String(ctx.cdPerfil) === lvl.scopeId;
      if (lvl.level === 'USUARIO')
        return ctx.nmUsuario !== undefined && ctx.nmUsuario.toLowerCase() === lvl.scopeId.toLowerCase();
      return false;
    });

    const sortedApplicable = [...applicable].sort((a, b) => LEVEL_PRIORITY[b.level] - LEVEL_PRIORITY[a.level]);
    const winner = sortedApplicable[0] ?? param.levels[0];

    const overrideStack: ParameterLevelValue[] = param.levels
      .filter((lvl) => {
        // Keep all matching context levels + global so user sees full override stack
        if (lvl.level === 'GLOBAL') return true;
        if (lvl.level === 'ESTABELECIMENTO')
          return ctx.cdEstabelecimento === undefined || String(ctx.cdEstabelecimento) === lvl.scopeId;
        if (lvl.level === 'PERFIL')
          return ctx.cdPerfil === undefined || String(ctx.cdPerfil) === lvl.scopeId;
        if (lvl.level === 'USUARIO')
          return ctx.nmUsuario === undefined || ctx.nmUsuario.toLowerCase() === lvl.scopeId.toLowerCase();
        return true;
      })
      .sort((a, b) => LEVEL_PRIORITY[a.level] - LEVEL_PRIORITY[b.level])
      .map((lvl) => ({
        ...lvl,
        isWinner: lvl.level === winner.level && lvl.scopeId === winner.scopeId,
      }));

    return {
      nrSequencia: param.nrSequencia,
      cdParametro: param.cdParametro,
      cdFuncao: param.cdFuncao,
      dsParametro: param.dsParametro,
      sourceTable: param.sourceTable,
      effectiveValue: winner.value,
      winningLevel: winner.level,
      winningScopeLabel: winner.scopeLabel,
      defaultValue: param.defaultValue,
      isOverridden: winner.value !== param.defaultValue || winner.level !== 'GLOBAL',
      overrideStack,
      referencedInObjects: param.referencedInObjects,
    };
  });
}

export function compareParameterContexts(
  cdFuncao: number | undefined,
  contextA: ParameterResolveInput['context'],
  contextB: ParameterResolveInput['context']
): Array<{
  nrSequencia: number;
  cdParametro: string;
  cdFuncao: number;
  dsParametro: string;
  resA: ParameterResolution;
  resB: ParameterResolution;
  diverges: boolean;
}> {
  const listA = resolveTasyParameters({ cdFuncao, context: contextA });
  const listB = resolveTasyParameters({ cdFuncao, context: contextB });

  return listA.map((resA) => {
    const resB = listB.find((b) => b.nrSequencia === resA.nrSequencia && b.cdFuncao === resA.cdFuncao) ?? resA;
    return {
      nrSequencia: resA.nrSequencia,
      cdParametro: resA.cdParametro,
      cdFuncao: resA.cdFuncao,
      dsParametro: resA.dsParametro,
      resA,
      resB,
      diverges: resA.effectiveValue !== resB.effectiveValue || resA.winningLevel !== resB.winningLevel,
    };
  });
}
