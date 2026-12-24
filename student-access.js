// All practice pages enter through this gate, including direct question links.
const DetAccess = (() => {
  const key = 'det-practice.device.v1';

  function takeInvite(href, replace) {
    const url = new URL(href);
    if (url.searchParams.get('join') !== '1') return null;
    const match = /^#bind=([0-9a-f]{24})$/i.exec(url.hash);
    // Do not persist the code in the address bar, history state or local storage.
    replace(url.pathname);
    return match ? match[1].toUpperCase() : '';
  }

  function randomSession() {
    return Array.from(crypto.getRandomValues(new Uint8Array(32)),
      n => n.toString(16).padStart(2, '0')).join('');
  }

  async function enter(api, teacherPreview) {
    if (teacherPreview) {
      return { id: 'teacher-view', name: '', call: async () => { throw new Error('teacher_view'); } };
    }

    let invite = takeInvite(location.href, path => history.replaceState(null, '', path));
    const dialog = document.createElement('dialog');
    dialog.className = 'det-auth';
    dialog.dataset.novocab = '1';
    dialog.setAttribute('aria-labelledby', 'det-title');
    dialog.innerHTML = `
      <form autocomplete="off">
        <h1 id="det-title">绑定个人练习码</h1>
        <p>有专属链接？请直接在常用浏览器打开。也可以在这里输入老师发给你的备用码。</p>
        <label for="det-code">个人练习码</label>
        <input id="det-code" autocomplete="off" autocapitalize="characters"
          spellcheck="false" maxlength="48" required placeholder="24 位字母和数字">
        <button class="det-primary" type="submit">绑定并开始练习</button>
      </form>
      <div role="status" aria-live="polite">正在确认设备…</div>
      <button class="det-retry" hidden>重试连接</button>
      <nav><a href="./">返回目录</a><a href="作答记录-老师登录版本.html">老师入口</a></nav>`;
    const form = dialog.querySelector('form');
    const code = dialog.querySelector('input');
    const submit = form.querySelector('button');
    const message = dialog.querySelector('[role=status]');
    const retry = dialog.querySelector('.det-retry');
    retry.onclick = () => location.reload();
    form.hidden = true;
    dialog.oncancel = event => event.preventDefault();
    document.body.append(dialog);
    dialog.showModal();

    let session;
    const request = (action, data = {}, options = {}) => api('rpc/det_student', {
      method: 'POST', ...options,
      body: JSON.stringify({ p_action: action, p_session: session, p_data: data })
    });

    function showForm(text) {
      // A preview or a newly opened tab must never redeem an invitation.
      if (invite) {
        dialog.querySelector('h1').textContent = '绑定这台设备';
        dialog.querySelector('p').textContent = '请确认这是老师私发给你的链接。在自己的常用浏览器绑定后，登录可保持 90 天。';
        dialog.querySelector('p').className = 'det-invite-note';
        dialog.querySelector('label').hidden = true;
        code.hidden = code.disabled = true;
        submit.textContent = '确认绑定，进入练习目录';
        text = '链接仅可使用一次。请勿使用无痕窗口或公共设备。';
      } else if (invite === '') {
        text = '链接不完整，请重新打开老师发来的完整链接。也可以使用备用码。';
      }
      message.textContent = text;
      retry.hidden = true;
      form.hidden = false;
      submit.disabled = false;
      if (!invite) code.focus();
    }

    async function identify() {
      try {
        session = localStorage.getItem(key);
      } catch {
        message.textContent = '请允许此网站使用浏览器存储，再重新打开练习。';
        retry.hidden = false;
        return;
      }
      if (session) {
        try {
          const active = await request('me');
          if (invite !== null) {
            invite = null;
            message.textContent = '此浏览器已绑定 ' + active.name + '，新链接未使用。如需换账号，请先在练习页退出原账号，再打开原链接。';
            const go = dialog.querySelector('nav a');
            go.textContent = '继续使用 ' + active.name;
            return;
          }
          return active;
        } catch (error) {
          if (!error.message.includes('session_expired')) {
            message.textContent = '暂时无法验证设备，请检查网络后重试。';
            retry.hidden = false;
            return;
          }
          if (localStorage.getItem(key) === session) localStorage.removeItem(key);
          showForm('设备授权已过期或已撤销，请向老师索取新码。');
        }
      } else {
        showForm('每个码只可使用一次，有效期 24 小时。');
      }

      return new Promise(resolve => {
        form.onsubmit = async event => {
          event.preventDefault();
          if (submit.disabled) return;
          const value = invite || code.value.replace(/[\s-]/g, '').toUpperCase();
          if (!/^[0-9A-F]{24}$/.test(value)) {
            showForm('请检查练习码，完整粘贴全部 24 位。');
            return;
          }
          submit.disabled = true;
          message.textContent = '正在绑定…';
          try {
            if (localStorage.getItem(key)) {
              message.textContent = '此浏览器已在其他页面绑定，请刷新后确认账号。';
              retry.hidden = false;
              return;
            }
            session = randomSession();
            // Save before sending so a lost response is recoverable by reloading.
            localStorage.setItem(key, session);
            const profile = await request('bind', { code: value });
            code.value = '';
            if (invite) {
              invite = null;
              if (localStorage.getItem(key) !== session || !profile?.id || !profile.name) {
                message.textContent = '绑定状态已变化，请刷新后确认。';
                retry.hidden = false;
                return;
              }
              location.replace('./');
              return;
            }
            resolve(profile);
          } catch (error) {
            if (error.message.includes('invalid_code')) {
              if (localStorage.getItem(key) === session) localStorage.removeItem(key);
              if (invite) {
                invite = null;
                form.hidden = true;
                message.textContent = '链接无效、已使用或已过期。已绑定请用原浏览器打开练习目录，否则请联系老师重新发码。';
                return;
              }
              showForm('练习码无效、已使用或已过期，请向老师确认。');
            } else {
              message.textContent = '绑定结果暂时无法确认，请允许浏览器存储并重试连接。若仍未绑定，请重新打开原链接。';
              retry.hidden = false;
            }
          }
        };
      });
    }

    const profile = await identify();
    if (!profile) return;
    if (localStorage.getItem(key) !== session || !profile.id || !profile.name) {
      message.textContent = '登录状态已变化，请重新打开。';
      retry.hidden = false;
      return;
    }
    dialog.close();
    dialog.remove();

    const bar = document.createElement('div');
    bar.className = 'det-device';
    bar.dataset.novocab = '1';
    bar.innerHTML = '<a href="./">练习目录</a><span></span><button type="button">退出设备</button>';
    bar.querySelector('span').textContent = profile.name;
    const logout = bar.querySelector('button');
    document.body.prepend(bar);
    for (const field of document.querySelectorAll('#who,#pv-name,#student-name')) {
      field.value = profile.name;
      field.readOnly = true;
      field.setAttribute('aria-label', '已绑定的学生缩写');
    }

    let locked = false;
    function lock() {
      if (locked) return;
      locked = true;
      document.body.append(dialog);
      form.hidden = true;
      message.textContent = '设备授权已结束。请重新登录，使用同一学生账号继续。';
      retry.textContent = '重新登录';
      retry.hidden = false;
      dialog.showModal();
    }
    async function call(action, data, options) {
      if (locked || localStorage.getItem(key) !== session) {
        lock();
        throw new Error('session_expired');
      }
      try {
        return await request(action, data, options);
      } catch (error) {
        if (error.message.includes('session_expired')) lock();
        throw error;
      }
    }
    logout.onclick = async () => {
      if (!confirm('退出后需要老师重新发码。请先确认作答已同步。确定退出此设备？')) return;
      logout.disabled = true;
      try {
        await call('logout');
      } catch (error) {
        if (!locked) {
          alert('暂时无法退出，请检查网络后重试。');
          logout.disabled = false;
          return;
        }
      }
      locked = true;
      if (localStorage.getItem(key) === session) localStorage.removeItem(key);
      location.replace('./');
    };
    window.addEventListener('storage', () => {
      if (localStorage.getItem(key) !== session) lock();
    });
    window.addEventListener('pageshow', event => {
      if (event.persisted) location.reload();
    });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && !locked) call('me').catch(() => {});
    });
    return { ...profile, call };
  }

  // Serialize writes. A later draft must never replace an enqueued final submission.
  function saver(send, setBadge, studentId) {
    const queue = new Map();
    const prefix = 'det-practice.pending.' + studentId + '.';
    let busy = false;
    let timer;
    function schedule(ms) {
      clearTimeout(timer);
      timer = setTimeout(flush, ms);
    }
    function save(row, { now = false } = {}) {
      const snapshot = structuredClone({ task_type: window.SYNC_ADAPTER.task, ...row });
      if (queue.get(row.id)?.row.status === 'submitted') return;
      if (row.status === 'submitted') {
        try { localStorage.setItem(prefix + row.id, JSON.stringify(snapshot)); } catch {}
      }
      queue.set(row.id, { row: snapshot, keepalive: now });
      if (now) flush();
      else schedule(1500);
    }
    async function flush() {
      if (busy || !queue.size) return;
      busy = true;
      const entry = queue.values().next().value;
      const { row, keepalive } = entry;
      let delay = 0;
      setBadge('busy', '☁ 保存中…');
      try {
        const ack = await send(row, { keepalive });
        if (!ack?.ok) throw new Error('missing_ack');
        if (queue.get(row.id) === entry) queue.delete(row.id);
        if (row.status === 'submitted') {
          save.lastOk = row.id;
          try { localStorage.removeItem(prefix + row.id); } catch {}
          setBadge('ok', '✓ 已交卷，云端已确认');
        } else {
          setBadge('ok', '☁ 已自动保存');
        }
      } catch (error) {
        if (/session_expired|record_unavailable|invalid_/.test(error.message)) {
          if (queue.get(row.id) === entry) queue.delete(row.id);
          setBadge('err', '保存未完成，请核对账号或联系老师');
        } else {
          delay = 5000;
          setBadge('err', '云端尚未确认，正在重试…');
        }
      } finally {
        busy = false;
        if (queue.size) schedule(delay);
      }
    }
    save.resume = () => {
      for (const key of Object.keys(localStorage)) {
        if (!key.startsWith(prefix)) continue;
        try {
          const row = JSON.parse(localStorage.getItem(key));
          if (row.status === 'submitted' && row.task_type === window.SYNC_ADAPTER.task) save(row, { now: true });
        } catch {}
      }
    };
    return save;
  }
  return { enter, saver };
})();
