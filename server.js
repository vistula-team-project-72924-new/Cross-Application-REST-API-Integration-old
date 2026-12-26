import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { openStorage } from './storage.js';

function asset(filename, type) {
    const file = new URL('./public/' + filename, import.meta.url);
    return { body: readFileSync(file), type };
}

const files = {
    '/': asset('index.html', 'text/html'),
    '/app.js': asset('app.js', 'text/javascript'),
    '/style.css': asset('style.css', 'text/css')
};

function json(res, status, data) {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(data));
}

function validate(product) {
    return typeof product?.name === 'string' && product.name.trim().length > 0 &&
        product.name.length <= 100 && typeof product.description === 'string' &&
        product.description.length <= 500 && Number.isInteger(product.priceCents) &&
        product.priceCents >= 0 && product.priceCents <= 100000000 &&
        Number.isInteger(product.stock) && product.stock >= 0 && product.stock <= 1000000;
}

function requestError(status, message) {
    const error = new Error(message);
    error.status = status;
    return error;
}

async function readProduct(req) {
    if (req.headers['content-type']?.split(';')[0] !== 'application/json') {
        throw requestError(415, 'Send JSON.');
    }

    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
        size += chunk.length;
        if (size > 16384) throw requestError(413, 'Product too large.');
        chunks.push(chunk);
    }

    let product;
    try {
        product = JSON.parse(Buffer.concat(chunks));
    } catch {
        throw requestError(400, 'Invalid JSON.');
    }
    if (!validate(product)) throw requestError(400, 'Check the name, description, price and stock.');

    return {
        name: product.name.trim(),
        description: product.description.trim(),
        priceCents: product.priceCents,
        stock: product.stock
    };
}

async function externalProducts(res, partnerUrl, timeout) {
    try {
        const response = await fetch(partnerUrl, {
            headers: { Accept: 'application/json' },
            redirect: 'error',
            signal: AbortSignal.timeout(timeout)
        });
        if (!response.ok) throw new Error('Partner offline');

        const products = await response.json();
        if (!Array.isArray(products)) throw new Error('Invalid partner response');
        for (const product of products) {
            if (!validate(product) || !Number.isSafeInteger(product.id) || product.id <= 0) {
                throw new Error('Invalid partner product');
            }
        }
        json(res, 200, { products });
    } catch {
        json(res, 503, { products: [], message: 'Partner catalog unavailable. Try again in a minute.' });
    }
}

async function localProducts(req, res, storage, password, id) {
    const method = req.method;
    const allowed = id ? ['GET', 'PUT', 'DELETE'] : ['GET', 'POST'];
    if (!allowed.includes(method)) {
        res.setHeader('Allow', allowed.join(', '));
        return json(res, 405, { message: 'Method not allowed.' });
    }
    if (method !== 'GET' && password && req.headers.authorization !== 'Bearer ' + password) {
        return json(res, 401, { message: 'Enter the editor password.' });
    }

    if (!id) {
        if (method === 'GET') return json(res, 200, await storage.list());
        const product = await storage.create(await readProduct(req));
        res.setHeader('Location', '/api/products/' + product.id);
        return json(res, 201, product);
    }

    let product;
    if (method === 'GET') product = await storage.get(id);
    if (method === 'PUT') product = await storage.update(id, await readProduct(req));
    if (method === 'DELETE') product = await storage.remove(id);
    if (!product) return json(res, 404, { message: 'Product no longer exists.' });
    if (method === 'DELETE') return json(res, 204);
    return json(res, 200, product);
}

export function catalog(storage, env, timeout = 5000) {
    const password = env.EDITOR_PASSWORD;
    const partnerUrl = env.PARTNER_API_URL || 'https://vistula-catalog-73597.onrender.com/api/products';
    if (env.NODE_ENV === 'production' && !password) throw new Error('Set EDITOR_PASSWORD');

    return createServer(async (req, res) => {
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('Content-Security-Policy', "default-src 'self'; frame-ancestors 'none'; base-uri 'none'");
        const path = req.url.split('?')[0];
        if (req.method === 'GET' && Object.hasOwn(files, path)) {
            const { type, body } = files[path];
            res.writeHead(200, { 'Content-Type': type + '; charset=utf-8' });
            return res.end(body);
        }
        if (req.method === 'GET' && path === '/api/external-products') {
            return externalProducts(res, partnerUrl, timeout);
        }

        const match = /^\/api\/products\/([1-9]\d{0,9})$/.exec(path);
        const id = match ? Number(match[1]) : null;
        if (path !== '/api/products' && (!id || id > 2147483647)) {
            return json(res, 404, { message: 'Unknown resource.' });
        }
        try {
            await localProducts(req, res, storage, password, id);
        } catch (error) {
            if (error.status) return json(res, error.status, { message: error.message });
            console.error(error.message);
            json(res, 503, { message: 'Local inventory unavailable. Retry shortly.' });
        }
    });
}

if (import.meta.main) {
    const storage = openStorage(process.env);
    const port = Number(process.env.PORT || 8080);
    const host = process.env.NODE_ENV === 'production' ? '0.0.0.0' : '127.0.0.1';
    const server = catalog(storage, process.env);
    server.listen(port, host, () => console.log('Supply Desk on http://' + host + ':' + port));
}
