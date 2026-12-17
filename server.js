const https = require('https');
const http = require('http');
const fs = require('fs');
const path = require('path');

// ---------------------------------------------------------------
// ARMAZENAMENTO PERMANENTE
// No Render, crie um Disk (ex.: mount path /data) e defina a
// variavel de ambiente DATA_DIR=/data. Tokens e vendedores ficam
// salvos la e sobrevivem a reinicios e deploys.
// ---------------------------------------------------------------
const DATA_DIR = process.env.DATA_DIR || __dirname;
try { fs.mkdirSync(DATA_DIR, {recursive: true}); } catch(e) {}
const TOKEN_FILE = path.join(DATA_DIR, 'tokens.json');
const VENDEDORES_FILE = path.join(DATA_DIR, 'vendedores.json');

const CLIENT_ID = process.env.CLIENT_ID || process.env.BLING_CLIENT_ID || '31dd8ce7bbc6f81357f77bd708d55d066d5a8e9e';
const CLIENT_SECRET = process.env.CLIENT_SECRET || process.env.BLING_CLIENT_SECRET || '7082a944fa4a4e5776e0cee250bc9ae1fdbf229e62d09e0568774278efcb';

// Refresh token inicial ("semente"). Para trocar sem commitar nada:
// altere a variavel REFRESH_TOKEN no painel do Render e salve.
const SEED_REFRESH = process.env.REFRESH_TOKEN || process.env.BLING_REFRESH_TOKEN || 'a010b57a4a2156875a7f86e397a5d255d42d52e1';

var REFRESH_TOKEN = SEED_REFRESH;
var accessToken = '';
var tokenExpiry = 0;

// Carrega o ultimo refresh token salvo (o Bling troca a cada renovacao)
(function carregarTokens() {
  try {
    if (fs.existsSync(TOKEN_FILE)) {
      var t = JSON.parse(fs.readFileSync(TOKEN_FILE, 'utf8'));
      // So usa o arquivo se ele veio da mesma semente atual
      if (t.seed === SEED_REFRESH && t.refresh_token) {
        REFRESH_TOKEN = t.refresh_token;
        if (t.access_token && t.expiry) {
          accessToken = t.access_token;
          tokenExpiry = t.expiry;
        }
      }
    }
  } catch(e) { console.error('Erro lendo tokens.json:', e.message); }
})();

function salvarTokens() {
  try {
    fs.writeFileSync(TOKEN_FILE, JSON.stringify({
      seed: SEED_REFRESH,
      refresh_token: REFRESH_TOKEN,
      access_token: accessToken,
      expiry: tokenExpiry
    }));
  } catch(e) { console.error('Erro salvando tokens.json:', e.message); }
}

const ADMIN_SENHA = 'calcados24h';

var VENDEDORES_DEFAULT = {
  '15596884435': {nome: 'Carla', tipo: 'atacado'},
  '15596717991': {nome: 'Jardel', tipo: 'atacado'},
  '15596375893': {nome: 'Ana Karine', tipo: 'atacado'},
  '15596984953': {nome: 'Raquel', tipo: 'atacado'},
  '15596999989': {nome: 'Talison', tipo: 'atacado'},
  '15597005311': {nome: 'Caio Jardel', tipo: 'atacado'},
  '10619057007': {nome: 'Lucas', tipo: 'varejo'},
  '15596933252': {nome: 'Ana Karollyne', tipo: 'varejo'},
  '15596868930': {nome: 'Dorathy', tipo: 'varejo'},
  '15596730913': {nome: 'Emilli', tipo: 'varejo'},
  '15596884243': {nome: 'Jessica', tipo: 'varejo'},
  '15596884245': {nome: 'Larissa', tipo: 'varejo'},
  '15597002319': {nome: 'Gisele', tipo: 'varejo'},
  '15596999818': {nome: 'Kerrigan', tipo: 'varejo'}
};

function carregarVendedores() {
  try {
    if (fs.existsSync(VENDEDORES_FILE)) {
      return JSON.parse(fs.readFileSync(VENDEDORES_FILE, 'utf8'));
    }
  } catch(e) {}
  return JSON.parse(JSON.stringify(VENDEDORES_DEFAULT));
}

function salvarVendedores(v) {
  try { fs.writeFileSync(VENDEDORES_FILE, JSON.stringify(v, null, 2)); } catch(e) {}
}

var vendedores = carregarVendedores();

// Renovacao com trava: o refresh token do Bling so pode ser usado UMA vez.
// Se duas renovacoes rodarem ao mesmo tempo, a segunda invalida a primeira.
var renovando = null;

function renewToken() {
  if (renovando) return renovando;
  renovando = doRenew().then(function(t) {
    renovando = null;
    return t;
  }, function(e) {
    renovando = null;
    throw e;
  });
  return renovando;
}

function doRenew() {
  return new Promise(function(resolve, reject) {
    var creds = Buffer.from(CLIENT_ID + ':' + CLIENT_SECRET).toString('base64');
    var body = 'grant_type=refresh_token&refresh_token=' + encodeURIComponent(REFRESH_TOKEN);
    var req = https.request({
      hostname: 'api.bling.com.br',
      path: '/Api/v3/oauth/token',
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Authorization': 'Basic ' + creds,
        'Content-Length': Buffer.byteLength(body)
      }
    }, function(res) {
      var data = '';
      res.on('data', function(chunk) { data += chunk; });
      res.on('end', function() {
        try {
          var json = JSON.parse(data);
          if (json.access_token) {
            accessToken = json.access_token;
            if (json.refresh_token) REFRESH_TOKEN = json.refresh_token;
            tokenExpiry = Date.now() + (5 * 60 * 60 * 1000);
            salvarTokens(); // grava o refresh token novo na hora
            console.log('Token renovado!');
            resolve(accessToken);
          } else {
            console.error('Erro ao renovar:', JSON.stringify(json));
            reject(json);
          }
        } catch(e) { reject(e); }
      });
    });
    req.on('error', reject);
    req.write(body);
    req.end();
  });
}

async function getToken() {
  if (!accessToken || Date.now() > tokenExpiry - (30 * 60 * 1000)) {
    await renewToken();
  }
  return accessToken;
}

// Renova de tempos em tempos e tenta de novo em 5 min se falhar
setInterval(function() {
  renewToken().catch(function(e) { console.error('Renovacao falhou:', e); });
}, 4 * 60 * 60 * 1000);

// Ao ligar, ja garante um token valido
getToken().catch(function(e) { console.error('Token inicial falhou:', e); });

function getBody(req) {
  return new Promise(function(resolve) {
    var data = '';
    req.on('data', function(chunk) { data += chunk; });
    req.on('end', function() {
      try { resolve(JSON.parse(data)); } catch(e) { resolve({}); }
    });
  });
}

var server = http.createServer(async function(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') { res.writeHead(200); res.end(); return; }

  // TOKEN
  if (req.url === '/token' && req.method === 'GET') {
    try {
      var token = await getToken();
      res.writeHead(200, {'Content-Type': 'application/json'});
      res.end(JSON.stringify({access_token: token}));
    } catch(e) {
      res.writeHead(500, {'Content-Type': 'application/json'});
      res.end(JSON.stringify({error: String(e && e.error_description || e && e.error || e)}));
    }
    return;
  }

  // STATUS (diagnostico, sem segredos)
  if (req.url === '/status' && req.method === 'GET') {
    res.writeHead(200, {'Content-Type': 'application/json'});
    res.end(JSON.stringify({
      armazenamento_permanente: !!process.env.DATA_DIR,
      pasta: DATA_DIR,
      token_valido: !!accessToken && Date.now() < tokenExpiry,
      token_expira_em: tokenExpiry ? new Date(tokenExpiry).toISOString() : null,
      vendedores: Object.keys(vendedores).length
    }));
    return;
  }

  // LISTAR VENDEDORES
  if (req.url === '/vendedores' && req.method === 'GET') {
    res.writeHead(200, {'Content-Type': 'application/json'});
    res.end(JSON.stringify(vendedores));
    return;
  }

  // ADICIONAR VENDEDOR
  if (req.url === '/vendedores' && req.method === 'POST') {
    var body = await getBody(req);
    if (body.senha !== ADMIN_SENHA) {
      res.writeHead(401, {'Content-Type': 'application/json'});
      res.end(JSON.stringify({error: 'Senha incorreta'}));
      return;
    }
    if (!body.id || !body.nome || !body.tipo) {
      res.writeHead(400, {'Content-Type': 'application/json'});
      res.end(JSON.stringify({error: 'Campos obrigatorios: id, nome, tipo'}));
      return;
    }
    vendedores[String(body.id)] = {nome: body.nome, tipo: body.tipo};
    salvarVendedores(vendedores);
    res.writeHead(200, {'Content-Type': 'application/json'});
    res.end(JSON.stringify({ok: true, vendedores: vendedores}));
    return;
  }

  // REMOVER VENDEDOR
  if (req.url.indexOf('/vendedores/') === 0 && req.method === 'DELETE') {
    var body = await getBody(req);
    if (body.senha !== ADMIN_SENHA) {
      res.writeHead(401, {'Content-Type': 'application/json'});
      res.end(JSON.stringify({error: 'Senha incorreta'}));
      return;
    }
    var id = req.url.replace('/vendedores/', '');
    delete vendedores[id];
    salvarVendedores(vendedores);
    res.writeHead(200, {'Content-Type': 'application/json'});
    res.end(JSON.stringify({ok: true, vendedores: vendedores}));
    return;
  }

  res.writeHead(200, {'Content-Type': 'application/json'});
  res.end(JSON.stringify({status: 'ok'}));
});

var PORT = process.env.PORT || 3000;
server.listen(PORT, function() { console.log('Server running on port ' + PORT + ' | dados em ' + DATA_DIR); });
