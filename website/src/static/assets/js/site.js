/* DayDayOS 官网交互：BOT 头像墙、下载切换、进入动效、首屏截图推近、复制命令 */
{
  // BOT 头像墙：名单写在 <div class="marquee" data-bots='[["名称","分工"],...]'> 上
  const C = ['#e45b00', '#7c4dce', '#1f9d63', '#d23b5a', '#2f6fd6', '#c98a00', '#0f8f8f', '#b4467d'];
  const face = v => [
    '<circle cx="16.4" cy="18.5" r="2.2" fill="#fff"/>',
    '<rect x="14.2" y="17.4" width="4.6" height="2.2" rx="1.1" fill="#fff"/>',
    '<circle cx="14.6" cy="18.3" r="1.5" fill="#fff"/><circle cx="18.6" cy="18.3" r="1.5" fill="#fff"/>',
    '<path d="M13.8 17.6q2.6 3 5.2 0" stroke="#fff" stroke-width="1.8" fill="none" stroke-linecap="round"/>'
  ][v];
  const av = (c, v) => `<svg viewBox="4 5 22 24" aria-hidden="true"><path d="M12.5 6.5H17.5a8 8 0 0 1 0 16H12.5a2 2 0 0 1-2-2V8.5a2 2 0 0 1 2-2z" fill="${c}" opacity=".32"/><path d="M8.5 10.5H14a8 8 0 0 1 0 16H8.5a2 2 0 0 1-2-2V12.5a2 2 0 0 1 2-2z" fill="${c}"/><rect x="9.7" y="13" width="2.4" height="11" rx="1.2" fill="#fff"/>${face(v)}</svg>`;
  const esc = s => String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  document.querySelectorAll('.marquee[data-bots]').forEach((m, k) => {
    let list = [];
    try { list = JSON.parse(m.dataset.bots); } catch (e) { return; }
    const off = k * 3;
    const h = list.map(([n, r], i) => `<div class="bot"><span class="av">${av(C[(i + off) % C.length], (i + off) % 4)}</span><span><b>${esc(n)}</b><small>${esc(r)}</small></span></div>`).join('');
    const t = m.querySelector('.track');
    t.innerHTML = h + `<div class="dup" style="display:contents" aria-hidden="true">${h}</div>`;
  });

  // 网页版 / 桌面版切换
  const tabs = [...document.querySelectorAll('.tab')];
  const show = t => tabs.forEach(x => {
    const on = x === t;
    x.setAttribute('aria-selected', on);
    document.getElementById(x.getAttribute('aria-controls')).hidden = !on;
  });
  tabs.forEach((t, i) => {
    t.addEventListener('click', () => show(t));
    t.addEventListener('keydown', e => {
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { const n = tabs[(i + 1) % tabs.length]; n.focus(); show(n); }
    });
  });

  // 复制命令
  document.querySelectorAll('.copy').forEach(b => b.addEventListener('click', async () => {
    const txt = b.previousElementSibling.textContent;
    try { await navigator.clipboard.writeText(txt); b.textContent = b.dataset.done; }
    catch (e) { b.textContent = b.dataset.fail; }
    setTimeout(() => { b.textContent = b.dataset.label; }, 1800);
  }));

  // 进入动效与首屏推近
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const rises = document.querySelectorAll('.rise');
  if (reduce || !('IntersectionObserver' in window)) rises.forEach(el => el.classList.add('in'));
  else {
    const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { threshold: .12 });
    rises.forEach(el => io.observe(el));
  }
  const shot = document.getElementById('heroShot');
  if (shot && !reduce) {
    const onScroll = () => {
      const r = shot.getBoundingClientRect();
      const p = Math.min(1, Math.max(0, 1 - r.top / innerHeight));
      shot.style.setProperty('--s', (.92 + .08 * p).toFixed(3));
    };
    addEventListener('scroll', onScroll, { passive: true });
    onScroll();
  }
}

// GitHub Star 数：从 GitHub API 取数，缓存 1 小时；取不到时保持隐藏，只显示图标
{
  const els = document.querySelectorAll('[data-stars]');
  const KEY = 'ddos-gh-stars';
  const fmt = n => n >= 1000 ? (n / 1000).toFixed(n >= 10000 ? 0 : 1).replace(/\.0$/, '') + 'k' : String(n);
  const fill = n => els.forEach(el => { el.firstElementChild.nextElementSibling.textContent = fmt(n); el.hidden = false; });
  if (els.length) {
    let cached = null;
    try { cached = JSON.parse(localStorage.getItem(KEY)); } catch (e) {}
    if (cached && typeof cached.n === 'number') fill(cached.n);
    if (!cached || Date.now() - cached.t > 36e5) {
      fetch('https://api.github.com/repos/sobadgirl/DayDayOS', { headers: { Accept: 'application/vnd.github+json' } })
        .then(r => r.ok ? r.json() : Promise.reject(r.status))
        .then(d => {
          if (typeof d.stargazers_count !== 'number') return;
          fill(d.stargazers_count);
          try { localStorage.setItem(KEY, JSON.stringify({ n: d.stargazers_count, t: Date.now() })); } catch (e) {}
        })
        .catch(() => {});
    }
  }
}
