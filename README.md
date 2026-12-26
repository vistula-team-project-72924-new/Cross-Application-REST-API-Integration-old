# Supply Desk

Supply Desk is a web catalog for campus supplies. Users can search products and filter by stock across two sections. **Our products** lists items owned by Supply Desk, which an editor can add, update or delete. **Partner products** displays read-only items fetched from Campus Supply Catalog.

| Application | Student | Student ID | Public application | Source code |
| --- | --- | --- | --- | --- |
| Supply Desk | Mykhailo Sivak | **72924** | [Planned Render address](https://vistula-catalog-72924.onrender.com/) (deployment pending) | [Supply Desk repository](https://github.com/vistula-team-project-72924-new/Cross-Application-REST-API-Integration) |
| Campus Supply Catalog | Damir Rymsha | **73597** | [Partner application](https://vistula-catalog-73597.onrender.com/) | [Partner repository](https://github.com/vistula-team-project-73597/cross-application-rest-integration) |

## Architecture

Each application runs its own Node.js backend and owns a separate Supabase database. The diagram shows the intended public deployment. The two directions have been tested locally.

```mermaid
flowchart TB
    subgraph A["Supply Desk · 72924"]
        UIA["Web interface"] -->|Local and partner requests| APIA["Node.js backend on Render"]
        APIA <-->|Local CRUD| DBA[("Supabase · desk_products")]
    end
    subgraph B["Campus Supply Catalog · 73597"]
        UIB["Web interface"] -->|Local and partner requests| APIB["Node.js backend on Render"]
        APIB <-->|Local CRUD| DBB[("Supabase · integration_products")]
    end
    APIA -->|"GET /api/products"| APIB
    APIB -->|"GET /api/products"| APIA
```

Each browser requests both lists from its own backend. The backend handles `GET /api/external-products` by calling the other application's `GET /api/products` over HTTP. That endpoint returns only the owner's records, preventing recursive calls. Neither application reads the other database or stores a copy of partner products.

Supply Desk gives the partner request five seconds. If the partner is offline, responds too slowly or returns invalid data, the partner section displays **Retry**. Local reads and edits continue independently.

## Run locally

Install Node.js 24. From the project directory, start the server with the following command. No packages or cloud credentials are required.

```sh
node server.js
```

1. Open [Supply Desk locally](http://127.0.0.1:8080/). The first launch creates `data/desk.sqlite` with four sample products.
2. Use **Add product**, **Edit** and **Delete** to manage local items. Reload the page to verify persistence.
3. Check **Partner products** against the [partner's public API](https://vistula-catalog-73597.onrender.com/api/products). Use **Refresh** to fetch changes.
4. To run the automated tests, use `node --test` in a separate terminal. The suite uses temporary databases, local HTTP servers and a mock Supabase API.

For custom settings, copy [.env.example](.env.example) to `.env` and start with `node --env-file=.env server.js`. Set `PARTNER_API_URL` to change the remote endpoint. Set both `SUPABASE_URL` and `SUPABASE_SECRET_KEY` to use your own Supabase database instead of SQLite. The default local server listens on loopback and accepts edits without a password. Production requires Supabase and an `EDITOR_PASSWORD`.

## REST API

The following examples use the local base URL `http://127.0.0.1:8080`. Public reads require no password. On a protected server, include `Authorization: Bearer <EDITOR_PASSWORD>` for POST, PUT and DELETE. The examples use the default local configuration.

| Method | Path | Success | Result |
| --- | --- | --- | --- |
| GET | `/api/products` | 200 | All local products |
| GET | `/api/products/{id}` | 200 | One local product |
| POST | `/api/products` | 201 | Created product and a Location header |
| PUT | `/api/products/{id}` | 200 | Updated local product |
| DELETE | `/api/products/{id}` | 204 | Empty response body |
| GET | `/api/external-products` | 200 | Partner products in a JSON object |

POST and PUT require all four fields as JSON. The database assigns a positive integer `id` unique within its own catalog. Two different catalogs can use the same ID.

| Field | Type | Rules |
| --- | --- | --- |
| `name` | String | 1–100 characters, cannot be blank |
| `description` | String | Up to 500 characters, may be empty |
| `priceCents` | Integer | 0–100,000,000 grosz, where 100 grosz equals 1 PLN |
| `stock` | Integer | 0–1,000,000 units |

### List local products

```http
GET /api/products HTTP/1.1
Host: 127.0.0.1:8080
```

Example response for a catalog with one item, **200 OK**. An empty catalog returns `[]`.

```json
[
  {"id":1,"name":"Canvas tote","description":"Natural cotton with reinforced handles","priceCents":3490,"stock":24}
]
```

### Create a product

```http
POST /api/products HTTP/1.1
Host: 127.0.0.1:8080
Content-Type: application/json

{"name":"Blue pen","description":"Fine tip","priceCents":450,"stock":20}
```

**201 Created** with `Location: /api/products/2`. Use the returned ID for the following requests.

```json
{"id":2,"name":"Blue pen","description":"Fine tip","priceCents":450,"stock":20}
```

### Read one product

```http
GET /api/products/2 HTTP/1.1
Host: 127.0.0.1:8080
```

**200 OK**

```json
{"id":2,"name":"Blue pen","description":"Fine tip","priceCents":450,"stock":20}
```

### Update a product

```http
PUT /api/products/2 HTTP/1.1
Host: 127.0.0.1:8080
Content-Type: application/json

{"name":"Blue pen","description":"Fine tip","priceCents":450,"stock":18}
```

**200 OK**

```json
{"id":2,"name":"Blue pen","description":"Fine tip","priceCents":450,"stock":18}
```

### Delete a product

```http
DELETE /api/products/2 HTTP/1.1
Host: 127.0.0.1:8080
```

**204 No Content** has no response body. A subsequent GET for the deleted ID returns **404 Not Found**.

```json
{"message":"Product no longer exists."}
```

### Fetch partner products

```http
GET /api/external-products HTTP/1.1
Host: 127.0.0.1:8080
```

**200 OK**

```json
{
  "products": [
    {"id":1,"name":"Grid notebook","description":"A5, 80 sheets","priceCents":1299,"stock":12}
  ]
}
```

If the partner request fails, Supply Desk returns **503 Service Unavailable**.

```json
{"products":[],"message":"Partner catalog unavailable. Try again in a minute."}
```

Other errors include 400 for invalid JSON or fields, 401 for a missing or incorrect editor password, 405 for an unsupported local product method, 413 for a request body over 16 KiB and 415 for an unsupported content type.

## Screenshots

### Supply Desk during local integration testing

The upper section shows four editable products from Supply Desk. The lower section shows the Grid notebook fetched over REST from a separate local instance of Campus Supply Catalog.

![Supply Desk showing local products and the partner's Grid notebook](docs/catalog.png)

<!-- After deployment, add the two public-site screenshots here using docs/supply-desk-live.png and docs/partner-live.png. -->

## Deploy

1. Create your own [Supabase project](https://supabase.com/dashboard). Run [database.sql](database.sql) once in SQL Editor. Confirm desk_products has four rows and the Data API exposes the public schema. Row level security is enabled. Only the backend uses the secret key.
2. Publish the project to your own new GitHub repository when ready. Keep .env and data/ private.
3. In [Render](https://dashboard.render.com/), create a Blueprint connected to your repository using [render.yaml](render.yaml). Set SUPABASE_URL to the project URL (https://PROJECT_REF.supabase.co), SUPABASE_SECRET_KEY to the server secret from Supabase Settings → API Keys (sb_secret_…), and EDITOR_PASSWORD to a separate, long random alphanumeric password. Enter secrets directly in Render. The Blueprint sets NODE_ENV=production, Node 24 and PARTNER_API_URL=https://vistula-catalog-73597.onrender.com/api/products.
4. Open the assigned Render URL. Test add, edit and delete. The first write prompts for the editor password, which stays in page memory until reload. Give the evaluator access to the editor password privately if required. Never share the Supabase key.
5. Send Damir the actual Render URL with /api/products appended. He must set PARTNER_API_URL in his own service and redeploy. Neither student needs access to the other database.
6. Open both sites and verify each site's /api/products returns only its own rows. Check /api/external-products on both sites against the opposite site. Edit a product on each site and refresh its partner view. Confirm changes survive a service restart. Record the repository and deployment links above.
7. Keep both services and databases active until grading ends. [Free Render instances](https://render.com/docs/free) can sleep after 15 minutes. Open both sites and refresh after startup if a request times out. Consider always-on hosting if immediate responses are required. Check the Supabase dashboard for project pauses.
