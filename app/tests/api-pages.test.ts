import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { fillTemplate, isPrivateAddress, parseApiRequest, RateWindow, slugify } from '../app/lib/api-pages.ts';
import type { DocTree } from '../app/lib/doc-ops.ts';

const template: DocTree = {
  version: 1,
  root: [
    { id: 'a', type: 'html', props: { html: '<header>topo</header>', name: 'Topo' } },
    { id: 'b', type: 'html', props: { html: '<p>LP do modelo</p>' } },
    {
      id: 's',
      type: 'section',
      children: [
        { id: 'c', type: 'html', props: { html: '<footer>white</footer>', name: 'Rodapé white' } },
        { id: 'd', type: 'html', props: { html: '<footer>saude</footer>', name: 'Rodapé Saúde' }, hidden: true },
      ],
    },
  ],
};

const ok = (body: Record<string, unknown>) => {
  const r = parseApiRequest(body);
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problem));
  return r.value;
};
const fails = (body: unknown) => {
  const r = parseApiRequest(body);
  assert.ok(!r.ok);
  return r.problem;
};

describe('parseApiRequest', () => {
  it('the minimal request: template, nome, html — draft, 2nd HTML block', () => {
    const v = ok({ template: 'template', nome: '529-CO-W-set', html: '<p>x</p>' });
    assert.equal(v.publicar, false);
    assert.equal(v.bloco, 2);
    assert.equal(v.simular, false);
  });

  it('produto as a number becomes text; bloco "3" becomes 3; a name stays a name', () => {
    assert.equal(ok({ template: 't', nome: 'n', html: 'x', produto: 8812345 }).produto, '8812345');
    assert.equal(ok({ template: 't', nome: 'n', html: 'x', bloco: '3' }).bloco, 3);
    assert.equal(ok({ template: 't', nome: 'n', html: 'x', bloco: 'LP' }).bloco, 'LP');
  });

  it('an unknown field is an error, not silence (a typo would publish the wrong page)', () => {
    const p = fails({ template: 't', nome: 'n', html: 'x', rodapé: 'white' });
    assert.equal(p.code, 'campo_desconhecido');
    assert.equal(p.field, 'rodapé');
  });

  it('missing pieces name the field', () => {
    assert.equal(fails({ nome: 'n', html: 'x' }).field, 'template');
    assert.equal(fails({ template: 't', html: 'x' }).field, 'nome');
    assert.equal(fails({ template: 't', nome: 'n' }).field, 'html');
    assert.equal(fails({ template: 't', nome: 'n', html: 'x', html_url: 'https://a/b' }).field, 'html');
    assert.equal(fails({ template: 't', nome: 'n', html_url: 'http://a/b' }).field, 'html_url');
    assert.equal(fails({ template: 't', nome: 'n', html: 'x', publicar: 'true' }).field, 'publicar');
    assert.equal(fails({ template: 't', nome: 'n', html: 'x', url: 'Com Espaço' }).field, 'url');
    assert.equal(fails([]).code, 'json_invalido');
  });

  it('refuses HTML over the limit with 413', () => {
    assert.equal(fails({ template: 't', nome: 'n', html: 'x'.repeat(1024 * 1024 + 1) }).status, 413);
  });
});

describe('fillTemplate', () => {
  it('puts the LP in the 2nd HTML block and leaves the template untouched', () => {
    const r = fillTemplate(template, { html: '<p>LP nova</p>', bloco: 2 });
    assert.ok(r.ok);
    assert.equal((r.value.doc.root[1].props as any).html, '<p>LP nova</p>');
    assert.equal(r.value.filled.position, 2);
    assert.equal((template.root[1].props as any).html, '<p>LP do modelo</p>');
  });

  it('rodape picks by name, ignoring case and accents, and hides the other footers', () => {
    const r = fillTemplate(template, { html: 'x', bloco: 2, rodape: 'saude' });
    assert.ok(r.ok);
    const [white, saude] = r.value.doc.root[2].children!;
    assert.equal(white.hidden, true);
    assert.equal(saude.hidden, undefined);
    assert.deepEqual(r.value.footer, { shown: 'Rodapé Saúde', hidden: ['Rodapé white'] });

    const w = fillTemplate(template, { html: 'x', bloco: 2, rodape: 'WHITE' });
    assert.ok(w.ok);
    assert.equal(w.value.doc.root[2].children![0].hidden, undefined);
    assert.equal(w.value.doc.root[2].children![1].hidden, true);
  });

  it('without rodape, the footers stay as the template has them', () => {
    const r = fillTemplate(template, { html: 'x', bloco: 2 });
    assert.ok(r.ok);
    assert.equal(r.value.footer, null);
    assert.equal(r.value.doc.root[2].children![1].hidden, true);
  });

  it('a block by name; a block that does not exist lists the ones that do', () => {
    const r = fillTemplate(template, { html: 'x', bloco: 'topo' });
    assert.ok(r.ok);
    assert.equal(r.value.filled.position, 1);

    const missing = fillTemplate(template, { html: 'x', bloco: 9 });
    assert.ok(!missing.ok);
    assert.equal(missing.problem.code, 'bloco_nao_encontrado');
    assert.match(missing.problem.message, /2 = "HTML"/);
  });

  it('a rodape no footer matches is an error with the footers available — never a guess', () => {
    const r = fillTemplate(template, { html: 'x', bloco: 2, rodape: 'black' });
    assert.ok(!r.ok);
    assert.equal(r.problem.code, 'rodape_nao_encontrado');
    assert.deepEqual(r.problem.details, { rodapes: ['Rodapé white', 'Rodapé Saúde'] });
  });

  it('a template whose footers have no name says how to name them', () => {
    const plain: DocTree = { version: 1, root: [{ id: 'a', type: 'html', props: { html: 'x' } }, { id: 'b', type: 'html', props: { html: 'y' } }] };
    const r = fillTemplate(plain, { html: 'x', bloco: 2, rodape: 'white' });
    assert.ok(!r.ok);
    assert.equal(r.problem.code, 'rodape_sem_blocos');
  });
});

describe('helpers', () => {
  it('slugify', () => {
    assert.equal(slugify('529-CO-W-set'), '529-co-w-set');
    assert.equal(slugify('  Pistola Pintura (Ñ) '), 'pistola-pintura-n');
    assert.equal(slugify('***'), 'pagina');
  });

  it('RateWindow lets max through per window, then says how long to wait', () => {
    const w = new RateWindow(2, 1000);
    assert.equal(w.take(0), 0);
    assert.equal(w.take(10), 0);
    assert.equal(w.take(20), 980);
    assert.equal(w.take(1001), 0);
  });

  it('private addresses are refused for html_url', () => {
    for (const ip of ['127.0.0.1', '10.1.2.3', '192.168.0.10', '172.20.0.1', '169.254.169.254', '::1', 'fd00::1', '::ffff:127.0.0.1']) {
      assert.equal(isPrivateAddress(ip), true, ip);
    }
    for (const ip of ['23.227.38.65', '151.101.1.1', '2606:4700::1']) assert.equal(isPrivateAddress(ip), false, ip);
  });
});
