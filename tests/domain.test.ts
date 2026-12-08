import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AUTHORITY_CATEGORY,
  NOMINEE_CATEGORIES,
  authorityDuplicateKey,
  categoryLabel,
  extractAuthorityRowsFromTable,
  extractNomineeRowsFromTable,
  formatBadgeId,
  inferAuthorityTheme,
  nomineeDuplicateKey,
  normalizeText,
  parseNomineeCategory,
} from '../shared/domain';

test('normalização e categorias de indicados', () => {
  assert.equal(NOMINEE_CATEGORIES.length, 5);
  assert.equal(AUTHORITY_CATEGORY, 'Autoridade');
  assert.equal(normalizeText('  Federação   Cearense  '), 'federacao cearense');
  assert.equal(parseNomineeCategory('Atleta masculino'), 'Atleta masculino');
  assert.equal(parseNomineeCategory('Tecnico'), 'Técnico');
  assert.equal(
    parseNomineeCategory('Atleta feminina com deficiência (PcD)'),
    'Atleta feminino PcD'
  );
  assert.equal(parseNomineeCategory('atleta masculino pcd'), 'Atleta masculino PcD');
  assert.equal(parseNomineeCategory('Autoridade'), null);
  assert.equal(parseNomineeCategory('Outro'), null);
  assert.equal(
    categoryLabel('Atleta feminino PcD'),
    'Atleta feminina com deficiência (PcD)'
  );
});

test('formatação de badge ID e inferência de tema VVIP/VIP', () => {
  assert.equal(formatBadgeId('012', 4), '012');
  assert.equal(formatBadgeId('7', 4), '007');
  assert.equal(formatBadgeId(null, 0), '001');
  assert.equal(inferAuthorityTheme('Very Vip', 'prata'), 'dourado');
  assert.equal(inferAuthorityTheme('VVIP', 'prata'), 'dourado');
  assert.equal(inferAuthorityTheme('VIP', 'dourado'), 'prata');
  assert.equal(inferAuthorityTheme('', 'dourado'), 'dourado');
  assert.equal(inferAuthorityTheme('', 'prata'), 'prata');
});

test('extração de planilha oficial de 6 colunas para autoridades (VVIP)', () => {
  const header = [
    'Nº',
    'Setor / Vaga autorizada',
    'Nome completo',
    'Cargo / Função',
    'Contato (opcional)',
    'Categoria',
  ];
  const rows = [
    ['001', 'ESTACION. DOCAS (DOURADA)', 'Elmano de Freitas', 'Governador do Estado do Ceará', '', 'Very Vip'],
    ['006', 'ESTACION. DOCAS (DOURADA)', 'André Peixoto Figueiredo Lima', 'Deputado Federal', '', 'Very Vip'],
    ['010', 'ESTACION. DOCAS (DOURADA)', 'Reginauro Sousa Nascimento', 'Deputado Estadual.', '', ''],
    ['', '', '', '', '', ''], // linha vazia separadora
    ['023', 'ESTACION. DOCAS (DOURADA)', 'Rennê Mazza', 'Presidente do Conselho Regional de Educação Física da 5ª Região – Ceará.', 'email@exemplo.com', 'VIP'],
    ['036', 'EST. INT. ENTR. P1 (DOURADA)', 'André Peixoto Figueiredo Lima', 'Deputado Federal', '', 'Very Vip'],
  ];

  const parsed = extractAuthorityRowsFromTable(header, rows, 'dourado');
  assert.equal(parsed.length, 5);

  assert.deepEqual(parsed[0], {
    badgeId: '001',
    sector: 'ESTACION. DOCAS (DOURADA)',
    name: 'Elmano de Freitas',
    role: 'Governador do Estado do Ceará',
    vipTier: 'Very Vip',
    theme: 'dourado',
  });
  assert.equal(parsed[2].badgeId, '010');
  assert.equal(parsed[2].theme, 'dourado');
  assert.equal(parsed[3].badgeId, '023');
  assert.equal(parsed[3].theme, 'prata');

  // Nº diferentes mantêm chaves distintas para revisão na prévia
  assert.notEqual(authorityDuplicateKey(parsed[1]), authorityDuplicateKey(parsed[4]));
});

test('extração de planilha legada de 2 colunas para autoridades e planilha de indicados', () => {
  const legacy = extractAuthorityRowsFromTable(
    ['Nome', 'Cargo'],
    [['Ana de Oliveira', 'Secretária de Esporte']],
    'prata'
  );
  assert.equal(legacy.length, 1);
  assert.equal(legacy[0].theme, 'prata');
  assert.equal(legacy[0].badgeId, '');

  const nominees = extractNomineeRowsFromTable(
    ['Nome', 'Federacao', 'Categoria'],
    [
      ['Caio Nogueira', 'Atletismo', 'Atleta masculino'],
      ['', '', ''],
      ['André Braga', 'Atletismo', 'Tecnico'],
    ]
  );
  assert.equal(nominees.length, 2);
  assert.equal(nominees[1].category, 'Técnico');
  assert.equal(
    nomineeDuplicateKey(nominees[0]),
    'caio nogueira|atletismo|atleta masculino'
  );
});
