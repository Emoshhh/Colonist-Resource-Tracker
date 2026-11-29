/**
 * MV3 content script'leri ES modülü olarak yüklenemiyor.
 * Bu küçük yükleyici gerçek modülü dinamik import ile devreye alır;
 * böylece kaynak dosyalar normal modül olarak kalır (Node testleri de import edebilir).
 */
/*
 * Sayfa dünyası kancası: colonist tahtayı canvas'a çiziyor, veriyi
 * WebSocket'ten alıyor. İçerik betiği sayfanın JS'ine erişemediği için
 * kanca <script> olarak enjekte ediliyor. Mümkün olan en erken anda
 * yapılmalı, yoksa oyunun soketi çoktan açılmış olur.
 */
function injectPageHook() {
  try {
    const el = document.createElement('script');
    el.src = chrome.runtime.getURL('src/page-hook.js');
    el.onload = () => el.remove();
    (document.head || document.documentElement).appendChild(el);
  } catch (err) {
    console.warn('[colonist-tracker] sayfa kancası enjekte edilemedi', err);
  }
}
injectPageHook();

(async () => {
  try {
    await import(chrome.runtime.getURL('src/main.js'));
  } catch (err) {
    console.error('[colonist-tracker] yüklenemedi', err);
  }
})();
