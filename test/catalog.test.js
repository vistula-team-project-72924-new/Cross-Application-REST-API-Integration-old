import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { catalog } from '../server.js';
import { openStorage } from '../storage.js';

const sample = { name: 'Pen', description: 'Blue', stock: 5, priceCents: 350 };

function send(url, method, product, password = 'editor') {
    return fetch(url, {
        method,
        headers: { Authorization: 'Bearer ' + password, 'Content-Type': 'application/json' },
        body: JSON.stringify(product)
    });
}

async function read(url) {
    const response = await fetch(url);
    assert.equal(response.status, 200);
    return response.json();
}

async function listen(t, server) {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => {
        server.close();
        server.closeAllConnections();
    });
    return 'http://127.0.0.1:' + server.address().port + '/api/';
}

function startCatalog(t, env = {}, timeout) {
    const storage = openStorage({ DB_FILE: ':memory:' });
    t.after(() => storage.close());
    return listen(t, catalog(storage, env, timeout));
}

test('protected writes, input validation, public reads and deletion', async t => {
    const api = await startCatalog(t, { EDITOR_PASSWORD: 'editor' });
    const url = api + 'products';
    const unauthorized = await send(url, 'POST', sample, 'wrong');
    assert.equal(unauthorized.status, 401);

    const invalidFields = [{ name: ' ' }, { priceCents: 1.5 }, { stock: -1 }, { description: null }];
    for (const fields of invalidFields) {
        const response = await send(url, 'POST', { ...sample, ...fields });
        assert.equal(response.status, 400);
    }

    const created = await send(url, 'POST', sample);
    assert.equal(created.status, 201);
    assert.equal(created.headers.get('Location'), '/api/products/1');

    const item = url + '/1';
    assert.deepEqual(await read(item), { id: 1, ...sample });
    const updated = await send(item, 'PUT', { ...sample, stock: 0 });
    assert.equal((await updated.json()).stock, 0);

    const deleted = await send(item, 'DELETE');
    assert.equal(deleted.status, 204);
    assert.equal((await fetch(item)).status, 404);
    assert.deepEqual(await read(url), []);
});

test('different catalogs keep their own records even with overlapping IDs', async t => {
    const partner = await startCatalog(t);
    const local = await startCatalog(t, { PARTNER_API_URL: partner + 'products' });
    const book = { ...sample, name: 'Book' };
    await send(partner + 'products', 'POST', sample);
    await send(local + 'products', 'POST', book);

    const external = await read(local + 'external-products');
    assert.deepEqual(external.products, [{ ...sample, id: 1 }]);
    assert.deepEqual(await read(local + 'products'), [{ ...book, id: 1 }]);
});

test('malformed response, HTTP error and timeout leave local writes available', async t => {
    let mode;
    const partner = createServer((req, res) => {
        if (mode === 'hang') return;
        if (mode === 'error') res.statusCode = 500;
        res.end('[{"id":1}]');
    });
    const remote = await listen(t, partner);
    const local = await startCatalog(t, { PARTNER_API_URL: remote + 'products' }, 100);

    for (mode of ['invalid', 'error', 'hang']) {
        const external = await fetch(local + 'external-products');
        assert.equal(external.status, 503);
        const created = await send(local + 'products', 'POST', sample);
        assert.equal(created.status, 201);
    }
});

test('production requires Supabase and editor authentication', () => {
    const env = { NODE_ENV: 'production' };
    assert.throws(() => openStorage(env), /SUPABASE_URL/);
    assert.throws(() => catalog({}, env), /EDITOR_PASSWORD/);
});

test('Supabase adapter maps REST calls and requests returned rows', async t => {
    const storage = openStorage({
        SUPABASE_URL: 'https://example.invalid',
        SUPABASE_SECRET_KEY: 'test-key'
    });
    const calls = [];
    t.mock.method(globalThis, 'fetch', async (url, options) => {
        assert.equal(url.pathname, '/rest/v1/desk_products');
        assert.equal(options.headers.apikey, 'test-key');
        assert.equal(options.headers.Prefer, 'return=representation');
        calls.push([options.method, url.searchParams.get('id')]);
        return Response.json([{ ...sample, id: 1 }]);
    });

    assert.equal((await storage.create(sample)).id, 1);
    assert.equal((await storage.list()).length, 1);
    await storage.get(1);
    await storage.update(1, sample);
    await storage.remove(1);
    assert.deepEqual(calls, [
        ['POST', null],
        ['GET', null],
        ['GET', 'eq.1'],
        ['PATCH', 'eq.1'],
        ['DELETE', 'eq.1']
    ]);
});
