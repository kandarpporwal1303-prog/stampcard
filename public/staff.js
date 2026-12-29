{
  const $ = i => document.getElementById(i), video = $('v'), cv = document.createElement('canvas'), cx = cv.getContext('2d', { willReadFrequently: true });
  let stream, card, busy = false;
  const post = async (path, body) => {
    const r = await fetch(location.pathname + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    if (r.status === 401) { location.reload(); throw Error('Log in again'); }
    const j = await r.json(); if (!r.ok) throw Error(j.error); return j;
  };
  const say = t => { $('msg').textContent = t; };
  const run = async f => { if (busy) return; busy = true; try { await f(); } catch (e) { say(e.message || 'No connection. Try again.'); } finally { busy = false; } };
  function show(j) {
    card = j; $('scan').hidden = true; $('found').hidden = false; $('found').innerHTML = '';
    const box = document.createElement('section'); box.className = 'card'; box.style.background = j.color; box.style.color = j.ink; box.innerHTML = j.html;
    const h = document.createElement('h2'); h.textContent = j.name; $('found').append(h, box);
    const btn = (t, cls, f) => { const b = document.createElement('button'); b.textContent = t; b.className = cls; b.onclick = () => run(f); $('found').append(b); };
    const act = (kind, text) => async () => { show(await post('/act', { id: card.id, kind })); say(text); navigator.vibrate?.(60); };
    btn('Add stamp', 'big', act('stamp', 'Stamp added'));
    if (j.rewards) btn('Use reward: ' + j.reward, '', act('redeem', 'Reward used'));
    if (j.canUndo) btn('Undo last', 'quiet', act('undo', 'Undone'));
    btn('Next customer', 'quiet', async () => { $('found').hidden = true; $('scan').hidden = false; card = null; say(''); $('code').value = ''; });
  }
  const find = code => run(async () => { say(''); show(await post('/find', { code })); });
  $('manual').onsubmit = e => { e.preventDefault(); if ($('code').value.trim()) find($('code').value.trim()); };
  $('start').onclick = async () => {
    try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } }); video.srcObject = stream; await video.play(); $('start').hidden = true; tick(); }
    catch { say('The camera is blocked. Allow it in your browser settings, or type the code.'); }
  };
  let bad = '', badAt = 0;
  function tick() {
    if (!card && !busy && video.videoWidth) {
      const s = Math.min(1, 640 / video.videoWidth); cv.width = video.videoWidth * s; cv.height = video.videoHeight * s;
      cx.drawImage(video, 0, 0, cv.width, cv.height);
      const q = jsQR(cx.getImageData(0, 0, cv.width, cv.height).data, cv.width, cv.height);
      // Don't hammer the server with the same unreadable code.
      if (q?.data && (q.data !== bad || Date.now() - badAt > 4000)) { bad = q.data; badAt = Date.now(); find(q.data); }
    }
    setTimeout(tick, 150);
  }
}
