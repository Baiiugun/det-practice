// Keep the single-use value out of HTTP request targets and link previews.
function detInviteURL(code, pageURL) {
  if (typeof code !== 'string' || !/^[0-9A-F]{24}$/.test(code)) throw new Error('invalid_code');
  const base = new URL(pageURL);
  if (base.protocol !== 'https:') throw new Error('https_required');
  const url = new URL('fb.html?join=1', base);
  url.hash = 'bind=' + code;
  return url.href;
}

// The database checks the existing teacher policy for every operation.
function setupDetManager(client) {
  const dialog = document.createElement('dialog');
  dialog.className = 'det-manager';
  dialog.setAttribute('aria-labelledby', 'det-heading');
  dialog.innerHTML = `
    <div class="det-row">
      <h2 id="det-heading">学生与练习码</h2>
      <button id="det-close" type="button">关闭</button>
    </div>
    <div role="alert"></div>
    <div role="status" aria-live="polite"></div>
    <fieldset>
      <form class="det-row">
        <label>新学生缩写
          <input id="det-name" placeholder="2–6 个英文字母，如 HQ" pattern="[A-Za-z]{2,6}" maxlength="6" autocomplete="off" required>
        </label>
        <button type="submit" class="det-primary">创建并发码</button>
      </form>
      <p>每名学生使用唯一缩写。遇到同名可增加一个字母。</p>
      <section id="det-current" hidden>
        <label>选择学生<select id="det-students"></select></label>
        <div class="det-row">
          <button id="det-reissue">重新发码</button>
          <button id="det-revoke">撤销设备和练习码</button>
        </div>
        <div class="det-code" hidden>
          <strong></strong>
          <textarea id="det-url" aria-label="学生专属链接" readonly rows="3" spellcheck="false" autocomplete="off"></textarea>
          <button id="det-copy" class="det-primary" type="button">复制学生专属链接</button>
          <button id="det-manual" type="button" aria-controls="det-raw" aria-expanded="false">显示备用码</button>
          <output id="det-raw" hidden></output>
          <p></p>
        </div>
        <details>
          <summary>核对并关联历史记录</summary>
          <p>仅勾选已确认属于该学生的记录。关联后，学生可读取对应的草稿和生词。原始记录会保留原缩写。</p>
          <div class="det-row">
            <label>原记录姓名或缩写<input id="det-source" maxlength="40"></label>
            <label>记录类型<select id="det-kind"><option value="work">作答</option><option value="words">生词</option></select></label>
          </div>
          <div class="det-row"><button id="det-preview">查找记录</button><button id="det-prev" hidden>上一页</button><button id="det-next" hidden>下一页</button></div>
          <div class="det-records"></div>
          <button class="det-primary" id="det-assign" hidden>关联已选记录</button>
        </details>
      </section>
    </fieldset>`;
  document.body.append(dialog);
  const get = selector => dialog.querySelector(selector);
  const name = get('#det-name');
  const select = get('#det-students');
  const records = get('.det-records');
  const issued = get('.det-code');
  const link = get('#det-url');
  const copyLink = get('#det-copy');
  const manual = get('#det-manual');
  const raw = get('#det-raw');
  const message = get('[role=status]');
  const error = get('[role=alert]');
  let students = [];
  let offset = 0;
  let version = 0;
  const selected = () => students.find(student => student.id === select.value);
  const detail = () => ({
    id: select.value, source: get('#det-source').value.trim(), kind: get('#det-kind').value
  });

  async function invoke(action, data = {}) {
    const current = version;
    const result = await client.rpc('det_manage', { p_action: action, p_data: data });
    if (current !== version || !dialog.open) throw new Error('closed');
    if (result.error) throw result.error;
    return result.data;
  }

  async function perform(task) {
    const current = version;
    if (get('fieldset').disabled) return;
    get('fieldset').disabled = true;
    error.textContent = '';
    message.textContent = '正在处理…';
    try {
      await task();
      if (message.textContent === '正在处理…') message.textContent = '';
    } catch (err) {
      if (current !== version) return;
      message.textContent = '';
      error.textContent = ({
        name_exists: '该缩写已有账号。换一个缩写，或选择原账号重新发码。',
        selection_changed: '记录归属有变化，请重新查找并核对。',
        teacher_required: '请用老师账号重新登录。'
      })[err.message] || '操作未确认。请检查连接并重新打开学生列表，核对状态后再试。';
    } finally {
      if (current === version) get('fieldset').disabled = false;
    }
  }
  function clearCode() {
    issued.hidden = true;
    link.value = '';
    raw.textContent = '';
    raw.hidden = true;
    manual.textContent = '显示备用码';
    manual.setAttribute('aria-expanded', 'false');
    copyLink.textContent = '复制学生专属链接';
  }
  function clearRecords() {
    offset = 0;
    records.replaceChildren();
    get('#det-assign').hidden = get('#det-next').hidden = get('#det-prev').hidden = true;
  }
  function selectStudent() {
    clearCode();
    clearRecords();
    get('details').open = false;
    get('#det-source').value = selected()?.name || '';
    message.textContent = '';
  }
  async function refresh(preferred) {
    students = await invoke('list');
    get('#det-current').hidden = students.length === 0;
    select.replaceChildren(...students.map(s => {
      const status = s.active ? '已绑定' : '无有效设备';
      return new Option(s.name + ' · ' + status + (s.pending ? ' · 有待兑换新码' : ''), s.id);
    }));
    const match = students.find(s => s.name === preferred);
    if (match) select.value = match.id;
    selectStudent();
  }
  async function issue(action, data) {
    clearCode();
    const result = await invoke(action, data);
    name.value = '';
    await refresh(result.name);
    link.value = detInviteURL(result.code, location.href);
    get('.det-code strong').textContent = result.name + ' 的专属绑定链接';
    raw.textContent = result.code.match(/.{4}/g).join('-');
    get('.det-code p').textContent = '仅私发给本人。链接与备用码共用一次绑定机会，有效期至 ' +
      new Date(result.until).toLocaleString() + '。关闭后无法再次查看。';
    issued.hidden = false;
    issued.scrollIntoView({ block: 'nearest' });
  }
  get('form').onsubmit = event => {
    event.preventDefault();
    perform(() => issue('create', { name: name.value.trim().toUpperCase() }));
  };
  get('#det-reissue').onclick = () => {
    if (confirm('给 ' + selected().name + ' 重新发码？原码立即失效，新设备绑定后原设备退出。')) {
      perform(() => issue('reissue', { id: select.value }));
    }
  };
  get('#det-revoke').onclick = () => {
    const target = selected();
    if (confirm('立即撤销 ' + target.name + ' 的登录和待用练习码？作答与生词会保留。')) {
      perform(async () => {
        await invoke('revoke', { id: target.id });
        await refresh(target.name);
        message.textContent = target.name + ' 的授权已撤销。';
      });
    }
  };
  manual.onclick = () => {
    raw.hidden = !raw.hidden;
    manual.textContent = raw.hidden ? '显示备用码' : '收起备用码';
    manual.setAttribute('aria-expanded', String(!raw.hidden));
  };
  link.onclick = () => link.select();
  copyLink.onclick = async () => {
    const url = link.value;
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      if (link.value === url) copyLink.textContent = '已复制完整链接';
    } catch {
      if (link.value !== url) return;
      link.focus();
      link.select();
      copyLink.textContent = '请手动复制上方完整链接';
    }
  };

  async function preview(start) {
    const source = detail();
    clearRecords();
    if (!source.source) { message.textContent = '请先填写原记录姓名或缩写。'; return; }
    const rows = await invoke('preview', { ...source, offset: start });
    offset = start;
    get('#det-prev').hidden = offset === 0;
    get('#det-next').hidden = rows.length < 100;
    get('#det-assign').hidden = rows.length === 0;
    if (!rows.length) records.textContent = '本页没有待关联记录。';
    for (const row of rows) {
      const label = document.createElement('label');
      const check = document.createElement('input');
      check.type = 'checkbox';
      check.value = row.id;
      const status = { submitted:'已交卷', in_progress:'草稿', abandoned:'已放弃', new:'新词', done:'已处理' };
      label.append(check, [new Date(row.stamp).toLocaleString(), row.task_type + ' #' + row.set_num,
        status[row.status] || '', row.sample, row.id.slice(0,8)].filter(Boolean).join(' · '));
      records.append(label);
    }
  }
  get('#det-source').oninput = get('#det-kind').onchange = clearRecords;
  get('#det-preview').onclick = () => perform(() => preview(0));
  get('#det-prev').onclick = () => perform(() => preview(Math.max(0,offset - 100)));
  get('#det-next').onclick = () => perform(() => preview(offset + 100));
  get('#det-assign').onclick = () => {
    const ids = [...records.querySelectorAll('input:checked')].map(input => input.value);
    if (!ids.length) { message.textContent = '请先勾选要关联的记录。'; return; }
    if (!confirm('确认将“' + detail().source + '”的 ' + ids.length + ' 条记录关联给 ' + selected().name + '？请核对归属。')) return;
    perform(async () => {
      const result = await invoke('assign', { ...detail(), ids });
      clearRecords();
      message.textContent = '已关联 ' + result.count + ' 条记录。';
    });
  };
  select.onchange = selectStudent;
  get('#det-close').onclick = () => dialog.close();
  dialog.onclose = () => {
    version++;
    clearCode();
    clearRecords();
    students = [];
    select.replaceChildren();
    get('#det-current').hidden = true;
    name.value = get('#det-source').value = '';
    get('fieldset').disabled = false;
  };
  const launch = document.getElementById('det-manage');
  launch.onclick = () => {
    dialog.showModal();
    perform(() => refresh());
  };
  return signedIn => {
    launch.hidden = !signedIn;
    if (!signedIn) dialog.close();
  };
}
