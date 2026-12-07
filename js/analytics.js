// Vercel Web Analytics: conta visitas sem cookies e sem guardar dados pessoais. O script é servido pelo
// próprio Vercel (mesma origem, por isso a CSP não precisa mudar) e só existe no site publicado com o
// Analytics ativado no painel; no servidor local ele não é carregado.
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

if (!LOCAL_HOSTS.has(location.hostname)) {
  // Fila para eventos enviados antes de o script terminar de carregar.
  window.va = window.va || function va(...args) { (window.vaq = window.vaq || []).push(args); };
  const script = document.createElement('script');
  script.defer = true;
  script.src = '/_vercel/insights/script.js';
  document.head.append(script);
}
