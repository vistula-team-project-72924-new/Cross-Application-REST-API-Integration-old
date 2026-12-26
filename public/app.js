const local = document.querySelector('#local');
const partner = document.querySelector('#external');
const search = document.querySelector('#query');
const filter = document.querySelector('#filter');
const refresh = document.querySelector('#refresh');
const dialog = document.querySelector('dialog');
const form = document.querySelector('#product-form');
const formTitle = document.querySelector('#title');
const fields = form.querySelector('fieldset');
const warning = document.querySelector('#warning');
const auth = document.querySelector('#auth');
const formError = form.querySelector('[role=alert]');
const saveButton = document.querySelector('#save');

let localProducts = null;
let partnerProducts = null;
let editingId = null;
let deleting = false;
let password = '';

async function request(path, method = 'GET', product) {
    const headers = {};
    if (product) headers['Content-Type'] = 'application/json';
    if (method !== 'GET' && password) headers.Authorization = 'Bearer ' + password;

    const response = await fetch(path, { method, headers, body: JSON.stringify(product) });
    if (response.status === 204) return;
    if (response.status === 401) {
        password = '';
        auth.hidden = false;
        form.elements.password.focus();
    }
    const data = await response.json();
    if (!response.ok) throw new Error(data.message);
    return data;
}

function element(className, text = '') {
    const node = document.createElement('div');
    node.className = className;
    node.textContent = text;
    return node;
}

function actionButton(action, product) {
    const button = document.createElement('button');
    button.title = action + ' ' + product.name;
    button.setAttribute('aria-label', button.title);
    button.textContent = action;
    button.addEventListener('click', () => openEditor(product, action === 'Delete'));
    return button;
}

function productRow(product, editable) {
    const row = element('row');
    const item = element('item', product.name);
    const description = document.createElement('small');
    description.textContent = product.description;
    item.append(description);

    const price = element('', (product.priceCents / 100).toFixed(2) + ' PLN');
    const stock = product.stock ? element('stock', product.stock + ' in stock') : element('stock empty', 'Out of stock');
    row.append(item, price, stock);

    if (editable) {
        const actions = element('actions');
        actions.append(actionButton('Edit', product), actionButton('Delete', product));
        row.append(actions);
    }
    return row;
}

function matchesFilters(product) {
    if (filter.value === 'yes' && product.stock === 0) return false;
    if (filter.value === 'no' && product.stock > 0) return false;
    const text = product.name + ' ' + product.description;
    return text.toLowerCase().includes(search.value.trim().toLowerCase());
}

function render(section, products, editable) {
    const list = section.querySelector('.list');
    const visible = products.filter(matchesFilters);
    section.querySelector('output').textContent = visible.length;
    if (!visible.length) {
        const message = products.length ? 'No matching products.' : 'No products yet.';
        return list.replaceChildren(element('message', message));
    }

    const labels = element('row labels');
    labels.append(element('', 'Product'), element('', 'Price'), element('', 'Stock'));
    if (editable) labels.append(element('actions', 'Actions'));
    list.replaceChildren(labels, ...visible.map(product => productRow(product, editable)));
}

function applyFilters() {
    if (localProducts) render(local, localProducts, true);
    if (partnerProducts) render(partner, partnerProducts, false);
}

function showStatus(section, message, retry) {
    const status = element('message', message);
    if (retry) {
        const button = document.createElement('button');
        button.textContent = 'Retry';
        button.addEventListener('click', retry);
        status.append(button);
    }
    section.querySelector('output').textContent = '–';
    section.querySelector('.list').replaceChildren(status);
}

let localRequest = 0;

async function loadLocal() {
    const requestId = ++localRequest;
    localProducts = null;
    showStatus(local, 'Loading products…');
    try {
        const products = await request('/api/products');
        if (requestId !== localRequest) return;
        localProducts = products;
        render(local, products, true);
    } catch (error) {
        if (requestId === localRequest) showStatus(local, error.message, loadLocal);
    }
}

async function loadPartner() {
    refresh.disabled = true;
    partnerProducts = null;
    showStatus(partner, 'Loading products…');
    try {
        const data = await request('/api/external-products');
        partnerProducts = data.products;
        render(partner, partnerProducts, false);
    } catch (error) {
        showStatus(partner, error.message, loadPartner);
    } finally {
        refresh.disabled = false;
    }
}

function openEditor(product = null, remove = false) {
    form.reset();
    editingId = product ? product.id : null;
    deleting = remove;
    fields.hidden = remove;
    fields.disabled = remove;
    auth.hidden = true;
    formError.textContent = '';
    warning.textContent = '';
    saveButton.classList.toggle('danger', remove);

    if (remove) {
        formTitle.textContent = 'Delete product?';
        warning.textContent = `Remove “${product.name}” from our catalog? This cannot be undone.`;
        saveButton.textContent = 'Delete';
    } else if (product) {
        formTitle.textContent = 'Edit product';
        saveButton.textContent = 'Save changes';
        form.elements.product.value = product.name;
        form.elements.description.value = product.description;
        form.elements.price.value = (product.priceCents / 100).toFixed(2);
        form.elements.stock.value = product.stock;
    } else {
        formTitle.textContent = 'Add product';
        saveButton.textContent = 'Add product';
    }

    dialog.showModal();
    if (!remove) form.elements.product.focus();
}

async function saveProduct() {
    const path = '/api/products';
    if (deleting) return request(path + '/' + editingId, 'DELETE');

    const product = {
        name: form.elements.product.value,
        description: form.elements.description.value,
        priceCents: Math.round(form.elements.price.valueAsNumber * 100),
        stock: form.elements.stock.valueAsNumber
    };
    if (editingId === null) return request(path, 'POST', product);
    return request(path + '/' + editingId, 'PUT', product);
}

form.addEventListener('submit', async event => {
    event.preventDefault();
    if (saveButton.disabled) return;
    saveButton.disabled = true;
    password = form.elements.password.value || password;
    try {
        await saveProduct();
        form.elements.password.value = '';
        dialog.close();
        search.value = '';
        filter.value = '';
        applyFilters();
        loadLocal();
    } catch (error) {
        formError.textContent = error.message;
    } finally {
        saveButton.disabled = false;
    }
});

document.querySelector('#add').addEventListener('click', () => openEditor());
document.querySelector('#cancel').addEventListener('click', () => dialog.close());
refresh.addEventListener('click', loadPartner);
search.addEventListener('input', applyFilters);
filter.addEventListener('change', applyFilters);

loadLocal();
loadPartner();
