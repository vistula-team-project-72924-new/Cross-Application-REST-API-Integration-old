import { existsSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export function openStorage(env) {
    if (env.SUPABASE_URL || env.SUPABASE_SECRET_KEY || env.NODE_ENV === 'production') {
        if (!env.SUPABASE_URL || !env.SUPABASE_SECRET_KEY || new URL(env.SUPABASE_URL).protocol !== 'https:') {
            throw new Error('Configure SUPABASE_URL and SUPABASE_SECRET_KEY together.');
        }
        return supabaseStorage(env.SUPABASE_URL, env.SUPABASE_SECRET_KEY);
    }
    return sqliteStorage(env.DB_FILE || 'data/desk.sqlite');
}

function sqliteStorage(file) {
    const firstRun = !existsSync(file) && file !== ':memory:';
    mkdirSync(dirname(file), { recursive: true });
    const db = new DatabaseSync(file);
    db.exec(`
        CREATE TABLE IF NOT EXISTS products (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT,
            description TEXT,
            priceCents INTEGER,
            stock INTEGER
        )
    `);

    const insert = db.prepare(`
        INSERT INTO products (name, description, priceCents, stock)
        VALUES (?, ?, ?, ?) RETURNING *
    `);
    const update = db.prepare(`
        UPDATE products SET name = ?, description = ?, priceCents = ?, stock = ?
        WHERE id = ? RETURNING *
    `);

    if (firstRun) {
        insert.run('Canvas tote', 'Natural cotton with reinforced handles', 3490, 24);
        insert.run('Studio headphones', 'Over-ear design with a braided cable', 14900, 8);
        insert.run('Thermal bottle', 'Double-wall stainless steel, 500 ml', 5900, 16);
        insert.run('Mechanical pencil', 'Aluminium barrel with 0.5 mm lead', 1850, 0);
    }

    return {
        list: () => db.prepare('SELECT * FROM products ORDER BY id').all(),
        get: id => db.prepare('SELECT * FROM products WHERE id = ?').get(id),
        create: product => insert.get(product.name, product.description, product.priceCents, product.stock),
        update: (id, product) => update.get(product.name, product.description, product.priceCents, product.stock, id),
        remove: id => db.prepare('DELETE FROM products WHERE id = ? RETURNING *').get(id),
        close: () => db.close()
    };
}

function supabaseStorage(projectUrl, secretKey) {
    const endpoint = new URL('/rest/v1/desk_products', projectUrl);
    const pageSize = 500;

    async function request(method, query, product) {
        const url = new URL(endpoint);
        url.search = query;
        const response = await fetch(url, {
            method,
            headers: {
                apikey: secretKey,
                'Content-Type': 'application/json',
                Prefer: 'return=representation'
            },
            body: JSON.stringify(product),
            redirect: 'error',
            signal: AbortSignal.timeout(8000)
        });
        if (!response.ok) throw new Error('Supabase HTTP ' + response.status);
        return response.json();
    }

    async function list() {
        const products = [];
        while (true) {
            const query = `order=id.asc&limit=${pageSize}&offset=${products.length}`;
            const page = await request('GET', query);
            products.push(...page);
            if (page.length < pageSize) return products;
        }
    }

    async function singleProduct(method, id, product) {
        const query = id === null ? '' : 'id=eq.' + id;
        const rows = await request(method, query, product);
        return rows[0];
    }

    return {
        list,
        get: id => singleProduct('GET', id),
        create: product => singleProduct('POST', null, product),
        update: (id, product) => singleProduct('PATCH', id, product),
        remove: id => singleProduct('DELETE', id)
    };
}
