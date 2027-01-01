const CACHE_NAME = 'treino-v664';
// Cache próprio das ilustrações (ex/*.webp): fica fora da troca de versão, para não baixar
// tudo de novo a cada atualização do app. Se um desenho mudar, trocar o sufixo -v1.
// v2 (v0.9.2.68): desenhos trocados (agachamentos, rosca inversa) e o de tríceps nas paralelas,
// que estava vazio e ficou guardado assim nos aparelhos. Trocar o sufixo descarta o cache antigo.
const CACHE_EX = 'treino-ex-v6';   // v6 (v0.9.2.83): remada unilateral na polia e escalador redesenhados
const INDEX_CACHE_KEY = './index.html';

self.addEventListener('message', function(event) {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

const STATIC_ASSETS = [
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png'
];
// Biblioteca do Supabase com versão FIXA (v0.9.2.74): a mesma URL do index.html. Com "@2" qualquer versão
// 2.x nova entrava sozinha nos dois aparelhos, e este sw nem guardava a cópia: com sinal fraco o app
// esperava o arquivo antes de abrir. A URL tem a versão, então o conteúdo nunca muda (cache primeiro).
const LIB_SUPABASE = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.1/dist/umd/supabase.js';
// De fora do site: guardados um a um, sem derrubar a instalação se um deles não vier.
const EXTERNOS = [
  'https://fonts.googleapis.com/css2?family=Bebas+Neue&family=Barlow+Condensed:wght@600;700&family=DM+Mono:wght@300;400;500&family=DM+Sans:wght@300;400;600&display=swap',
  LIB_SUPABASE
];

self.addEventListener('install', function(event) {
  event.waitUntil(
    caches.open(CACHE_NAME).then(function(cache) {
      return cache.addAll(STATIC_ASSETS).then(function() {
        return Promise.all(EXTERNOS.map(function(u) { return cache.add(u).catch(function() {}); }));
      });
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', function(event) {
  event.waitUntil(
    caches.keys().then(function(keys) {
      return Promise.all(
        // Só os caches DESTE app (v0.9.2.71). O endereço broder33.github.io é dividido com a Agenda e o
        // Cache Storage é um só por endereço: apagar tudo que não era daqui apagava o cache da Agenda, e o
        // sw da Agenda fazia o mesmo com o daqui (sumiam a cópia offline e os desenhos guardados).
        keys.filter(function(key) { return key.indexOf('treino-') === 0 && key !== CACHE_NAME && key !== CACHE_EX; })
            .map(function(key) { return caches.delete(key); })
      );
    })
  );
  self.clients.claim();
});

self.addEventListener('fetch', function(event) {
  if (event.request.url.includes('api.anthropic.com')) return;
  if (event.request.url.includes('supabase.co')) return;
  if (event.request.url.includes('intervals.icu')) return;   // pedais do GPS: dado pessoal, nunca vai para o cache
  if (event.request.url.includes('fonts.gstatic.com')) return;
  if (event.request.url.includes('unpkg.com')) return;
  if (event.request.url === LIB_SUPABASE) {
    event.respondWith(
      caches.match(LIB_SUPABASE).then(function(hit) {
        // O <script> pede sem CORS; buscando com CORS a cópia guardada é uma resposta normal (não opaca).
        return hit || fetch(LIB_SUPABASE, { mode: 'cors', credentials: 'omit' }).then(function(resp) {
          if (resp && resp.ok) {
            var copia = resp.clone();
            event.waitUntil(caches.open(CACHE_NAME).then(function(c) { return c.put(LIB_SUPABASE, copia); }).catch(function() {}));
          }
          return resp;
        });
      })
    );
    return;
  }
  if (event.request.url.includes('jsdelivr.net')) return;

  // index.html always from network — never cached.
  // ATENÇÃO: fetch(event.request) puro ainda passa pelo CACHE HTTP do navegador (camada
  // separada do cache do Service Worker). O GitHub Pages manda header de cache no HTML, então
  // o PWA ficava preso numa versão antiga: no desktop o Ctrl+Shift+R ignora esse cache, mas no
  // Android não existe hard reload e fechar o app não o limpa. cache:'no-store' força ida real
  // à rede. Passamos a URL (string) em vez do Request porque construir um Request novo a partir
  // de um request com mode:'navigate' lança TypeError.
  // NETWORK-FIRST com queda para a ultima copia boa (v0.9.1.45).
  // Antes o catch devolvia uma pagina fixa de "Conecte-se", entao o app simplesmente NAO ABRIA
  // sem rede. A propriedade que motivou o desenho original — nunca servir HTML velho quando ha
  // rede — continua intacta: online a resposta vem sempre do fetch com cache:'no-store'. O que
  // muda e so o que acontece quando o fetch falha: em vez de tela morta, a ultima versao que
  // carregou com sucesso. Rodar uma versao antiga offline e muito melhor que nao abrir.
  // A chave do cache e fixa: requisicoes de navegacao variam (query string, hash) e cada
  // variante viraria uma entrada diferente.
  if (event.request.mode === 'navigate' || event.request.url.endsWith('index.html')) {
    event.respondWith(
      fetch(event.request.url, { cache: 'no-store', credentials: 'same-origin' })
        .then(function(resp) {
          if (resp && resp.ok && resp.type === 'basic') {
            var copia = resp.clone();
            // waitUntil para o SO nao matar a gravacao depois de a resposta seguir adiante.
            event.waitUntil(caches.open(CACHE_NAME).then(function(c) {
              return c.put(INDEX_CACHE_KEY, copia);
            }).catch(function() {}));
          }
          return resp;
        })
        .catch(function() {
          return caches.match(INDEX_CACHE_KEY).then(function(cached) {
            return cached || new Response('<h1>Offline</h1><p>Conecte-se para usar o app.</p>', {
              headers: { 'Content-Type': 'text/html' }
            });
          });
        })
    );
    return;
  }

  // Ilustrações dos exercícios: cache-first com gravação, para abrirem na academia sem sinal.
  if (/\/ex\/[^\/]+\.webp$/.test(new URL(event.request.url).pathname)) {
    event.respondWith(
      caches.open(CACHE_EX).then(function(c) {
        return c.match(event.request).then(function(hit) {
          return hit || fetch(event.request).then(function(resp) {
            // Arquivo vazio não entra no cache: ficaria preso no aparelho mesmo depois de corrigido.
            if (resp && resp.ok && resp.headers.get('content-length') !== '0') c.put(event.request, resp.clone());
            return resp;
          });
        });
      })
    );
    return;
  }

  // Static assets from cache
  event.respondWith(
    caches.match(event.request).then(function(cached) {
      return cached || fetch(event.request);
    })
  );
});
