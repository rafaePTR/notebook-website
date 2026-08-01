(function () {
  'use strict';

  var STORAGE_KEY = 'notebook_data_v1';
  var MOODS = ['Produktif', 'Semangat', 'Netral', 'Capek', 'Berat'];

  // ---------- Utilities ----------

  function pad(n) { return n < 10 ? '0' + n : '' + n; }

  function todayISO() {
    var d = new Date();
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  function nowTime() {
    var d = new Date();
    return pad(d.getHours()) + ':' + pad(d.getMinutes());
  }

  function isoToDate(iso) {
    var parts = iso.split('-');
    return new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
  }

  function addDays(iso, delta) {
    var d = isoToDate(iso);
    d.setDate(d.getDate() + delta);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  function formatLong(iso) {
    var d = isoToDate(iso);
    var days = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', "Jumat", 'Sabtu'];
    var months = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
    return days[d.getDay()] + ', ' + d.getDate() + ' ' + months[d.getMonth()] + ' ' + d.getFullYear();
  }

  function formatShort(iso) {
    var d = isoToDate(iso);
    var months = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
    return d.getDate() + ' ' + months[d.getMonth()];
  }

  function uid() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  function escapeHtml(s) {
    return s.replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  // ---------- State ----------

  var state = loadState();
  migrateJournal();

  function loadState() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (raw) return JSON.parse(raw);
    } catch (e) { /* ignore corrupt storage */ }
    return { tasks: [], journal: {} };
  }

  // Old format: journal[date] = { html, mood }
  // New format: journal[date] = [{ id, time, html, mood }]
  function migrateJournal() {
    var changed = false;
    Object.keys(state.journal).forEach(function (d) {
      var entry = state.journal[d];
      if (!Array.isArray(entry)) {
        state.journal[d] = [{
          id: uid(),
          time: '00:00',
          html: entry.html || '',
          mood: entry.mood || null
        }];
        changed = true;
      }
    });
    if (changed) saveState();
  }

  function saveState() {
    state.updatedAt = Date.now();
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) { /* storage full or unavailable */ }
    queueSyncPush();
  }

  // ---------- Sync antar device (Supabase, opsional) ----------
  // Semua state tetap jalan penuh lewat localStorage tanpa sync ini.
  // Sync cuma nyala kalau user isi URL + key + kode di panel Sync.

  var SYNC_CONFIG_KEY = 'notebook_sync_config_v1';
  var syncConfig = loadSyncConfig();
  var supabaseClient = null;
  var syncPushTimer = null;

  function loadSyncConfig() {
    try {
      var raw = localStorage.getItem(SYNC_CONFIG_KEY);
      if (raw) return JSON.parse(raw);
    } catch (e) { /* ignore corrupt storage */ }
    return null;
  }

  function saveSyncConfig(cfg) {
    syncConfig = cfg;
    try { localStorage.setItem(SYNC_CONFIG_KEY, JSON.stringify(cfg)); } catch (e) { /* ignore */ }
  }

  function clearSyncConfig() {
    syncConfig = null;
    try { localStorage.removeItem(SYNC_CONFIG_KEY); } catch (e) { /* ignore */ }
    supabaseClient = null;
  }

  function initSupabaseClient() {
    if (!syncConfig || !syncConfig.url || !syncConfig.key) { supabaseClient = null; return; }
    if (!window.supabase || !window.supabase.createClient) { supabaseClient = null; return; }
    try {
      supabaseClient = window.supabase.createClient(syncConfig.url, syncConfig.key);
    } catch (e) {
      supabaseClient = null;
    }
  }

  function genSyncCode() {
    var chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // huruf/angka yang gampang dibedain
    var out = '';
    for (var i = 0; i < 8; i++) out += chars[Math.floor(Math.random() * chars.length)];
    return out;
  }

  function setSyncStatus(msg) {
    var el = document.getElementById('syncStatusMessage');
    if (el) el.textContent = msg;
  }

  function updateSyncButtonLabel() {
    var dot = document.getElementById('syncStatusDot');
    var text = document.getElementById('syncStatusText');
    if (syncConfig && syncConfig.code) {
      text.textContent = 'Sync: ' + syncConfig.code;
      dot.classList.add('connected');
    } else {
      text.textContent = 'Sync antar device';
      dot.classList.remove('connected');
    }
  }

  function markSyncError(isError) {
    var dot = document.getElementById('syncStatusDot');
    if (dot) dot.classList.toggle('error', !!isError);
  }

  function pushToRemote() {
    if (!supabaseClient || !syncConfig || !syncConfig.code) return;
    supabaseClient
      .from('notebook_sync')
      .upsert({ code: syncConfig.code, data: state, updated_at: new Date(state.updatedAt).toISOString() }, { onConflict: 'code' })
      .then(function (res) {
        if (res.error) {
          setSyncStatus('Gagal sync: ' + res.error.message);
          markSyncError(true);
        } else {
          setSyncStatus('Tersinkron.');
          markSyncError(false);
        }
      })
      .catch(function () {
        setSyncStatus('Gagal sync (cek koneksi internet).');
        markSyncError(true);
      });
  }

  function queueSyncPush() {
    if (!syncConfig || !syncConfig.code || !supabaseClient) return;
    clearTimeout(syncPushTimer);
    syncPushTimer = setTimeout(pushToRemote, 1200);
  }

  function pullFromRemote(showStatus) {
    if (!supabaseClient || !syncConfig || !syncConfig.code) return;
    supabaseClient
      .from('notebook_sync')
      .select('data, updated_at')
      .eq('code', syncConfig.code)
      .maybeSingle()
      .then(function (res) {
        if (res.error) {
          setSyncStatus('Gagal ambil data: ' + res.error.message);
          markSyncError(true);
          return;
        }
        var row = res.data;
        if (row && row.data) {
          var remoteUpdated = new Date(row.updated_at).getTime();
          var localUpdated = state.updatedAt || 0;
          if (remoteUpdated > localUpdated) {
            state = row.data;
            state.updatedAt = remoteUpdated;
            migrateJournal();
            try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (e) { /* ignore */ }
            renderTasks();
            loadJournalDate(currentJournalDate);
            renderCalendar();
            setSyncStatus('Data diperbarui dari device lain.');
          } else if (showStatus) {
            setSyncStatus('Tersambung. Data sudah paling baru.');
          }
        } else {
          // Belum ada data tersimpan buat kode ini, kirim data lokal sebagai awalan
          pushToRemote();
        }
        markSyncError(false);
      })
      .catch(function () {
        setSyncStatus('Gagal konek (cek URL/key/koneksi).');
        markSyncError(true);
      });
  }

  var syncBtn = document.getElementById('syncBtn');
  var syncOverlay = document.getElementById('syncOverlay');
  var syncClose = document.getElementById('syncClose');
  var supabaseUrlInput = document.getElementById('supabaseUrlInput');
  var supabaseKeyInput = document.getElementById('supabaseKeyInput');
  var syncCodeInput = document.getElementById('syncCodeInput');
  var syncGenerateBtn = document.getElementById('syncGenerateBtn');
  var syncConnectBtn = document.getElementById('syncConnectBtn');
  var syncDisconnectBtn = document.getElementById('syncDisconnectBtn');

  function openSyncPanel() {
    if (syncConfig) {
      supabaseUrlInput.value = syncConfig.url || '';
      supabaseKeyInput.value = syncConfig.key || '';
      syncCodeInput.value = syncConfig.code || '';
    }
    setSyncStatus('');
    syncOverlay.hidden = false;
  }
  function closeSyncPanel() { syncOverlay.hidden = true; }

  syncBtn.addEventListener('click', openSyncPanel);
  syncClose.addEventListener('click', closeSyncPanel);
  syncOverlay.addEventListener('click', function (e) {
    if (e.target === syncOverlay) closeSyncPanel();
  });

  syncGenerateBtn.addEventListener('click', function () {
    syncCodeInput.value = genSyncCode();
  });

  syncConnectBtn.addEventListener('click', function () {
    var url = supabaseUrlInput.value.trim();
    var key = supabaseKeyInput.value.trim();
    var code = syncCodeInput.value.trim().toUpperCase();
    if (!url || !key || !code) {
      setSyncStatus('Isi URL, key, dan kode dulu (atau klik "Buat baru").');
      return;
    }
    saveSyncConfig({ url: url, key: key, code: code });
    initSupabaseClient();
    if (!supabaseClient) {
      setSyncStatus('Gagal bikin koneksi. Cek lagi URL & key-nya.');
      return;
    }
    setSyncStatus('Menyambungkan…');
    updateSyncButtonLabel();
    pullFromRemote(true);
  });

  syncDisconnectBtn.addEventListener('click', function () {
    if (!syncConfig) { closeSyncPanel(); return; }
    showConfirm('Putuskan sync di device ini? Data lokal tetap aman, cuma berhenti nyinkron.', function () {
      clearSyncConfig();
      supabaseUrlInput.value = '';
      supabaseKeyInput.value = '';
      syncCodeInput.value = '';
      setSyncStatus('Sync diputus.');
      updateSyncButtonLabel();
    });
  });

  // ---------- Custom confirm modal ----------
  // window.confirm() is unreliable inside sandboxed preview/artifact
  // iframes (often blocked silently), so we use our own modal instead.

  var confirmOverlay = document.getElementById('confirmOverlay');
  var confirmMessage = document.getElementById('confirmMessage');
  var confirmOk = document.getElementById('confirmOk');
  var confirmCancel = document.getElementById('confirmCancel');
  var pendingConfirmAction = null;

  function showConfirm(message, onConfirm) {
    confirmMessage.textContent = message;
    pendingConfirmAction = onConfirm;
    confirmOverlay.hidden = false;
  }
  function hideConfirm() {
    confirmOverlay.hidden = true;
    pendingConfirmAction = null;
  }
  confirmOk.addEventListener('click', function () {
    var action = pendingConfirmAction;
    hideConfirm();
    if (action) action();
  });
  confirmCancel.addEventListener('click', hideConfirm);
  confirmOverlay.addEventListener('click', function (e) {
    if (e.target === confirmOverlay) hideConfirm();
  });

  // ---------- Tab switching ----------

  var navItems = document.querySelectorAll('.nav-item');
  var panels = document.querySelectorAll('.tab-panel');

  navItems.forEach(function (btn) {
    btn.addEventListener('click', function () {
      var tab = btn.getAttribute('data-tab');
      navItems.forEach(function (b) { b.classList.toggle('active', b === btn); });
      panels.forEach(function (p) { p.classList.toggle('active', p.id === 'panel-' + tab); });
      if (tab === 'kalender') renderCalendar();
      closeSidebar();
    });
  });

  function goToTab(tab) {
    navItems.forEach(function (b) { b.classList.toggle('active', b.getAttribute('data-tab') === tab); });
    panels.forEach(function (p) { p.classList.toggle('active', p.id === 'panel-' + tab); });
  }

  // ---------- Mobile sidebar ----------

  var sidebar = document.getElementById('sidebar');
  var scrim = document.getElementById('scrim');
  var hamburgerBtn = document.getElementById('hamburgerBtn');
  var sidebarCloseBtn = document.getElementById('sidebarCloseBtn');

  function openSidebar() {
    sidebar.classList.add('open');
    scrim.classList.add('visible');
    hamburgerBtn.classList.add('active');
  }
  function closeSidebar() {
    sidebar.classList.remove('open');
    scrim.classList.remove('visible');
    hamburgerBtn.classList.remove('active');
  }
  hamburgerBtn.addEventListener('click', function () {
    if (sidebar.classList.contains('open')) closeSidebar();
    else openSidebar();
  });
  scrim.addEventListener('click', closeSidebar);
  sidebarCloseBtn.addEventListener('click', closeSidebar);

  // ---------- Header dates ----------

  var today = todayISO();
  document.getElementById('todayLabel').textContent = formatLong(today);
  document.getElementById('mobileDate').textContent = formatLong(today).split(',')[0];
  document.getElementById('tugasDateLabel').textContent = formatLong(today);

  // ================= TUGAS =================

  var taskList = document.getElementById('taskList');
  var taskEmptyState = document.getElementById('taskEmptyState');
  var addTaskForm = document.getElementById('addTaskForm');
  var taskInput = document.getElementById('taskInput');
  var priorityInput = document.getElementById('priorityInput');
  var priorityDropdown = document.getElementById('priorityDropdown');
  var priorityTrigger = document.getElementById('priorityTrigger');
  var priorityOptions = document.getElementById('priorityOptions');

  var PRIORITY_LABELS = { high: 'Wajib', mid: 'Biasa', low: 'Opsional' };

  function setPriority(value) {
    priorityInput.value = value;
    priorityTrigger.querySelector('.priority-trigger-label').textContent = PRIORITY_LABELS[value];
    priorityTrigger.querySelector('.priority-dot').className = 'priority-dot ' + value;
    priorityOptions.querySelectorAll('li').forEach(function (li) {
      li.classList.toggle('selected', li.getAttribute('data-value') === value);
    });
  }

  priorityTrigger.addEventListener('click', function (e) {
    e.stopPropagation();
    priorityOptions.hidden = !priorityOptions.hidden;
  });

  priorityOptions.addEventListener('click', function (e) {
    var li = e.target.closest('li');
    if (!li) return;
    setPriority(li.getAttribute('data-value'));
    priorityOptions.hidden = true;
  });

  document.addEventListener('click', function (e) {
    if (!priorityDropdown.contains(e.target)) priorityOptions.hidden = true;
  });
  var deadlineInput = document.getElementById('deadlineInput');
  var taskSearch = document.getElementById('taskSearch');
  var progressFill = document.getElementById('progressFill');
  var progressText = document.getElementById('progressText');
  var riwayatToggle = document.getElementById('riwayatToggle');
  var riwayatPanel = document.getElementById('riwayatPanel');

  function priorityLabel(p) {
    return p === 'high' ? 'Wajib' : p === 'low' ? 'Opsional' : 'Biasa';
  }

  function visibleTasks() {
    // Not-done tasks always show (carried forward automatically),
    // plus tasks completed today. Deadlines never remove a task —
    // they're just a label; overdue tasks stay exactly like any other.
    var q = taskSearch ? taskSearch.value.trim().toLowerCase() : '';
    return state.tasks.filter(function (t) {
      var visible = !t.done || t.dateCompleted === today;
      if (!visible) return false;
      if (q && t.text.toLowerCase().indexOf(q) === -1) return false;
      return true;
    }).sort(function (a, b) {
      if (a.done !== b.done) return a.done ? 1 : -1;
      var order = { high: 0, mid: 1, low: 2 };
      return order[a.priority] - order[b.priority];
    });
  }

  function renderTasks() {
    var tasks = visibleTasks();
    taskList.innerHTML = '';
    taskEmptyState.hidden = tasks.length > 0;

    tasks.forEach(function (t) {
      var li = document.createElement('li');
      li.className = 'task-item' + (t.done ? ' done' : '');

      var carryBadge = '';
      if (!t.done && t.dateAdded < today) {
        carryBadge = '<span class="carry-badge">dari kemarin</span>';
      }

      var deadlineBadge = '';
      if (t.deadline) {
        var overdue = !t.done && t.deadline < today;
        deadlineBadge = '<span class="deadline-badge' + (overdue ? ' overdue' : '') + '">' +
          (overdue ? 'lewat &middot; ' : '&#128197; ') + formatShort(t.deadline) + '</span>';
      }

      li.innerHTML =
        '<button class="task-check" data-id="' + t.id + '">' + (t.done ? '&#10003;' : '') + '</button>' +
        '<div class="task-body">' +
          '<div class="task-text" data-id="' + t.id + '">' + escapeHtml(t.text) + '</div>' +
          '<div class="task-meta">' +
            '<span class="priority-dot ' + t.priority + '" title="' + priorityLabel(t.priority) + '"></span>' +
            deadlineBadge +
            carryBadge +
          '</div>' +
        '</div>' +
        '<button class="task-edit" data-id="' + t.id + '" aria-label="Edit">&#9998;</button>' +
        '<button class="task-delete" data-id="' + t.id + '" aria-label="Hapus">&times;</button>';

      taskList.appendChild(li);
    });

    var completedToday = tasks.filter(function (t) { return t.done; }).length;
    var total = tasks.length;
    var pct = total ? Math.round((completedToday / total) * 100) : 0;
    progressFill.style.width = pct + '%';
    progressText.textContent = completedToday + '/' + total + ' selesai';

    renderRiwayat();
  }

  function startEditTask(id) {
    var task = state.tasks.find(function (t) { return t.id === id; });
    if (!task) return;
    var textEl = taskList.querySelector('.task-text[data-id="' + id + '"]');
    if (!textEl || textEl.querySelector('input')) return;

    var input = document.createElement('input');
    input.type = 'text';
    input.className = 'task-edit-input';
    input.value = task.text;
    textEl.textContent = '';
    textEl.appendChild(input);
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);

    function commit() {
      var val = input.value.trim();
      if (val) task.text = val;
      saveState();
      renderTasks();
    }

    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); commit(); }
      else if (e.key === 'Escape') { renderTasks(); }
    });
    input.addEventListener('blur', commit);
  }

  taskList.addEventListener('click', function (e) {
    var checkBtn = e.target.closest('.task-check');
    var delBtn = e.target.closest('.task-delete');
    var editBtn = e.target.closest('.task-edit');
    var textEl = e.target.closest('.task-text');

    if (checkBtn) {
      var id = checkBtn.getAttribute('data-id');
      var task = state.tasks.find(function (t) { return t.id === id; });
      if (task) {
        task.done = !task.done;
        task.dateCompleted = task.done ? today : null;
        saveState();
        renderTasks();
      }
    } else if (delBtn) {
      var did = delBtn.getAttribute('data-id');
      showConfirm('Hapus tugas ini? Tindakan ini tidak bisa dibatalkan.', function () {
        state.tasks = state.tasks.filter(function (t) { return t.id !== did; });
        saveState();
        renderTasks();
      });
    } else if (editBtn) {
      startEditTask(editBtn.getAttribute('data-id'));
    } else if (textEl) {
      startEditTask(textEl.getAttribute('data-id'));
    }
  });

  addTaskForm.addEventListener('submit', function (e) {
    e.preventDefault();
    var text = taskInput.value.trim();
    if (!text) return;
    state.tasks.push({
      id: uid(),
      text: text,
      priority: priorityInput.value,
      deadline: deadlineInput.value || null,
      done: false,
      dateAdded: today,
      dateCompleted: null
    });
    taskInput.value = '';
    deadlineInput.value = '';
    saveState();
    renderTasks();
  });

  if (taskSearch) {
    taskSearch.addEventListener('input', renderTasks);
  }

  function renderRiwayat() {
    var completed = state.tasks.filter(function (t) {
      return t.done && t.dateCompleted && t.dateCompleted !== today;
    });

    if (!completed.length) {
      riwayatPanel.innerHTML = '<p class="riwayat-day-label">Belum ada riwayat.</p>';
      return;
    }

    var byDate = {};
    completed.forEach(function (t) {
      if (!byDate[t.dateCompleted]) byDate[t.dateCompleted] = [];
      byDate[t.dateCompleted].push(t);
    });

    var dates = Object.keys(byDate).sort().reverse();
    riwayatPanel.innerHTML = dates.map(function (d) {
      var items = byDate[d].map(function (t) {
        return '<div class="riwayat-task">' + escapeHtml(t.text) + '</div>';
      }).join('');
      return '<div class="riwayat-day"><div class="riwayat-day-label">' + formatLong(d) + '</div>' + items + '</div>';
    }).join('');
  }

  riwayatToggle.addEventListener('click', function () {
    var hidden = riwayatPanel.hidden;
    riwayatPanel.hidden = !hidden;
    riwayatToggle.innerHTML = hidden
      ? 'Sembunyikan riwayat &#8593;'
      : 'Lihat riwayat tugas selesai &#8595;';
  });

  // ================= JURNAL =================

  var journalEntriesEl = document.getElementById('journalEntries');
  var journalEmptyState = document.getElementById('journalEmptyState');
  var jurnalDateLabel = document.getElementById('jurnalDateLabel');
  var jurnalPrev = document.getElementById('jurnalPrev');
  var jurnalNext = document.getElementById('jurnalNext');
  var jurnalToday = document.getElementById('jurnalToday');
  var wordCount = document.getElementById('wordCount');
  var journalSearch = document.getElementById('journalSearch');
  var journalResults = document.getElementById('journalResults');
  var addEntryBtn = document.getElementById('addEntryBtn');

  var currentJournalDate = today;

  function getEntries(dateIso) {
    return state.journal[dateIso] || [];
  }

  function countWords(html) {
    var text = html.replace(/<[^>]*>/g, ' ').trim();
    if (!text) return 0;
    return text.split(/\s+/).length;
  }

  function totalWordsForDate(dateIso) {
    return getEntries(dateIso).reduce(function (sum, e) {
      return sum + countWords(e.html || '');
    }, 0);
  }

  function renderJournalEntries() {
    var entries = getEntries(currentJournalDate);
    journalEntriesEl.innerHTML = '';
    journalEmptyState.hidden = entries.length > 0;

    entries.forEach(function (entry) {
      var card = document.createElement('div');
      card.className = 'journal-entry';
      card.setAttribute('data-id', entry.id);

      var moodChipsHtml = MOODS.map(function (m) {
        var sel = entry.mood === m ? ' selected' : '';
        return '<button type="button" class="mood-chip' + sel + '" data-mood="' + m + '">' + m + '</button>';
      }).join('');

      card.innerHTML =
        '<div class="journal-entry-head">' +
          '<span class="journal-entry-time">' + entry.time + '</span>' +
          '<div class="mood-chips-mini" data-id="' + entry.id + '">' + moodChipsHtml + '</div>' +
          '<button class="entry-delete" data-id="' + entry.id + '" aria-label="Hapus entry">&times;</button>' +
        '</div>' +
        '<div class="journal-entry-body" contenteditable="true" data-id="' + entry.id + '">' + (entry.html || '') + '</div>';

      journalEntriesEl.appendChild(card);
    });

    wordCount.textContent = totalWordsForDate(currentJournalDate) + ' kata';
  }

  function loadJournalDate(dateIso) {
    currentJournalDate = dateIso;
    jurnalDateLabel.textContent = formatLong(dateIso);
    renderJournalEntries();
  }

  function persistEntryBody(id, html) {
    var entries = getEntries(currentJournalDate);
    var entry = entries.find(function (e) { return e.id === id; });
    if (!entry) return;
    entry.html = html;
    saveState();
    wordCount.textContent = totalWordsForDate(currentJournalDate) + ' kata';
  }

  addEntryBtn.addEventListener('click', function () {
    if (!state.journal[currentJournalDate]) state.journal[currentJournalDate] = [];
    var entry = { id: uid(), time: nowTime(), html: '', mood: null };
    state.journal[currentJournalDate].push(entry);
    saveState();
    renderJournalEntries();
    var body = journalEntriesEl.querySelector('.journal-entry-body[data-id="' + entry.id + '"]');
    if (body) body.focus();
  });

  journalEntriesEl.addEventListener('input', function (e) {
    var body = e.target.closest('.journal-entry-body');
    if (!body) return;
    persistEntryBody(body.getAttribute('data-id'), body.innerHTML);
  });

  journalEntriesEl.addEventListener('click', function (e) {
    var chip = e.target.closest('.mood-chip');
    var delBtn = e.target.closest('.entry-delete');

    if (chip) {
      var groupId = chip.closest('.mood-chips-mini').getAttribute('data-id');
      var entries = getEntries(currentJournalDate);
      var entry = entries.find(function (en) { return en.id === groupId; });
      if (!entry) return;
      var mood = chip.getAttribute('data-mood');
      entry.mood = entry.mood === mood ? null : mood;
      saveState();
      renderJournalEntries();
    } else if (delBtn) {
      var did = delBtn.getAttribute('data-id');
      showConfirm('Hapus entry jurnal ini?', function () {
        state.journal[currentJournalDate] = getEntries(currentJournalDate).filter(function (en) { return en.id !== did; });
        if (!state.journal[currentJournalDate].length) delete state.journal[currentJournalDate];
        saveState();
        renderJournalEntries();
      });
    }
  });

  jurnalPrev.addEventListener('click', function () {
    loadJournalDate(addDays(currentJournalDate, -1));
  });
  jurnalNext.addEventListener('click', function () {
    loadJournalDate(addDays(currentJournalDate, 1));
  });
  jurnalToday.addEventListener('click', function () {
    loadJournalDate(today);
  });

  var toolbarBtns = document.querySelectorAll('.editor-toolbar button[data-cmd]');

  function updateToolbarState() {
    toolbarBtns.forEach(function (btn) {
      var cmd = btn.getAttribute('data-cmd');
      var active = false;
      try { active = document.queryCommandState(cmd); } catch (e) { /* unsupported */ }
      btn.classList.toggle('active', active);
    });
  }

  toolbarBtns.forEach(function (btn) {
    btn.addEventListener('mousedown', function (e) {
      // Prevent the button from stealing focus away from the entry body,
      // otherwise the selection/focus is lost before click fires and
      // execCommand has nothing to apply formatting to.
      e.preventDefault();
    });
    btn.addEventListener('click', function () {
      var active = document.activeElement;
      if (!active || !active.classList.contains('journal-entry-body')) return;
      document.execCommand(btn.getAttribute('data-cmd'), false, null);
      active.focus();
      persistEntryBody(active.getAttribute('data-id'), active.innerHTML);
      updateToolbarState();
    });
  });

  journalEntriesEl.addEventListener('keyup', function (e) {
    if (e.target.closest('.journal-entry-body')) updateToolbarState();
  });
  journalEntriesEl.addEventListener('mouseup', function (e) {
    if (e.target.closest('.journal-entry-body')) updateToolbarState();
  });
  journalEntriesEl.addEventListener('focusin', function (e) {
    if (e.target.closest('.journal-entry-body')) updateToolbarState();
  });
  document.addEventListener('selectionchange', function () {
    if (document.activeElement && document.activeElement.classList &&
        document.activeElement.classList.contains('journal-entry-body')) {
      updateToolbarState();
    }
  });

  journalSearch.addEventListener('input', function () {
    var q = journalSearch.value.trim().toLowerCase();
    journalResults.innerHTML = '';
    if (!q) return;

    var matches = [];
    Object.keys(state.journal).forEach(function (d) {
      getEntries(d).forEach(function (entry) {
        var text = (entry.html || '').replace(/<[^>]*>/g, ' ').toLowerCase();
        if (text.indexOf(q) !== -1 || (entry.mood || '').toLowerCase().indexOf(q) !== -1) {
          matches.push({ date: d, entry: entry });
        }
      });
    });
    matches.sort(function (a, b) {
      if (a.date !== b.date) return a.date < b.date ? 1 : -1;
      return a.entry.time < b.entry.time ? 1 : -1;
    });

    if (!matches.length) {
      journalResults.innerHTML = '<li class="journal-result-item">Tidak ada hasil.</li>';
      return;
    }

    matches.forEach(function (m) {
      var snippet = (m.entry.html || '').replace(/<[^>]*>/g, ' ').trim().slice(0, 70);
      var li = document.createElement('li');
      li.className = 'journal-result-item';
      li.innerHTML = '<span class="journal-result-date">' + m.date + ' &middot; ' + m.entry.time + '</span>' + escapeHtml(snippet);
      li.addEventListener('click', function () {
        loadJournalDate(m.date);
        journalSearch.value = '';
        journalResults.innerHTML = '';
      });
      journalResults.appendChild(li);
    });
  });

  // ================= KALENDER =================

  var calendarWeekdays = document.getElementById('calendarWeekdays');
  var calendarGrid = document.getElementById('calendarGrid');
  var calendarDetail = document.getElementById('calendarDetail');
  var calendarMonthLabel = document.getElementById('calendarMonthLabel');
  var calendarPrev = document.getElementById('calendarPrev');
  var calendarNext = document.getElementById('calendarNext');
  var calendarThisMonth = document.getElementById('calendarThisMonth');

  var todayDateObj = isoToDate(today);
  var calendarYear = todayDateObj.getFullYear();
  var calendarMonth = todayDateObj.getMonth(); // 0-indexed
  var selectedCalendarDate = today;

  var WEEKDAY_LABELS = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
  var MONTH_LABELS = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

  function tasksCompletedOn(dateIso) {
    return state.tasks.filter(function (t) { return t.done && t.dateCompleted === dateIso; });
  }

  function renderCalendar() {
    calendarWeekdays.innerHTML = WEEKDAY_LABELS.map(function (w) {
      return '<div class="calendar-weekday">' + w + '</div>';
    }).join('');

    calendarMonthLabel.textContent = MONTH_LABELS[calendarMonth] + ' ' + calendarYear;

    var firstOfMonth = new Date(calendarYear, calendarMonth, 1);
    var startOffset = firstOfMonth.getDay(); // 0 = Sunday
    var daysInMonth = new Date(calendarYear, calendarMonth + 1, 0).getDate();

    calendarGrid.innerHTML = '';

    for (var i = 0; i < startOffset; i++) {
      var blank = document.createElement('div');
      blank.className = 'calendar-cell empty';
      calendarGrid.appendChild(blank);
    }

    for (var day = 1; day <= daysInMonth; day++) {
      var dateIso = calendarYear + '-' + pad(calendarMonth + 1) + '-' + pad(day);
      var cell = document.createElement('button');
      cell.type = 'button';
      cell.className = 'calendar-cell';
      if (dateIso === today) cell.classList.add('is-today');
      if (dateIso === selectedCalendarDate) cell.classList.add('is-selected');

      var journalCount = getEntries(dateIso).length;
      var doneCount = tasksCompletedOn(dateIso).length;

      var dotsHtml = '';
      if (journalCount > 0) dotsHtml += '<span class="cal-dot cal-dot-journal" title="' + journalCount + ' catatan jurnal"></span>';
      if (doneCount > 0) dotsHtml += '<span class="cal-dot cal-dot-task" title="' + doneCount + ' tugas selesai"></span>';

      cell.innerHTML = '<span class="cal-day-num">' + day + '</span><span class="cal-dots">' + dotsHtml + '</span>';
      cell.setAttribute('data-date', dateIso);
      calendarGrid.appendChild(cell);
    }

    renderCalendarDetail();
  }

  function renderCalendarDetail() {
    if (!selectedCalendarDate) {
      calendarDetail.innerHTML = '<p class="calendar-detail-hint">Klik salah satu tanggal buat lihat detailnya.</p>';
      return;
    }

    var dateIso = selectedCalendarDate;
    var entries = getEntries(dateIso);
    var done = tasksCompletedOn(dateIso);

    var html = '<div class="calendar-detail-header">' + formatLong(dateIso) + '</div>';

    if (!entries.length && !done.length) {
      html += '<p class="calendar-detail-hint">Tidak ada catatan atau tugas selesai di tanggal ini.</p>';
    }

    if (entries.length) {
      html += '<div class="calendar-detail-section-title">Jurnal (' + entries.length + ')</div>';
      entries.forEach(function (entry) {
        var snippet = (entry.html || '').replace(/<[^>]*>/g, ' ').trim().slice(0, 90) || '(kosong)';
        html += '<div class="calendar-detail-journal-item" data-date="' + dateIso + '">' +
          '<span class="journal-entry-time">' + entry.time + '</span> ' + escapeHtml(snippet) +
          '</div>';
      });
    }

    if (done.length) {
      html += '<div class="calendar-detail-section-title">Tugas selesai (' + done.length + ')</div>';
      done.forEach(function (t) {
        html += '<div class="calendar-detail-task-item">' + escapeHtml(t.text) + '</div>';
      });
    }

    if (entries.length) {
      html += '<button type="button" class="btn-open-journal" data-date="' + dateIso + '">Buka di Jurnal &rarr;</button>';
    }

    calendarDetail.innerHTML = html;
  }

  calendarGrid.addEventListener('click', function (e) {
    var cell = e.target.closest('.calendar-cell');
    if (!cell || cell.classList.contains('empty')) return;
    selectedCalendarDate = cell.getAttribute('data-date');
    renderCalendar();
  });

  calendarDetail.addEventListener('click', function (e) {
    var openBtn = e.target.closest('.btn-open-journal');
    var journalItem = e.target.closest('.calendar-detail-journal-item');
    if (openBtn || journalItem) {
      var dateIso = (openBtn || journalItem).getAttribute('data-date');
      loadJournalDate(dateIso);
      goToTab('jurnal');
    }
  });

  calendarPrev.addEventListener('click', function () {
    calendarMonth--;
    if (calendarMonth < 0) { calendarMonth = 11; calendarYear--; }
    renderCalendar();
  });
  calendarNext.addEventListener('click', function () {
    calendarMonth++;
    if (calendarMonth > 11) { calendarMonth = 0; calendarYear++; }
    renderCalendar();
  });
  calendarThisMonth.addEventListener('click', function () {
    calendarYear = todayDateObj.getFullYear();
    calendarMonth = todayDateObj.getMonth();
    selectedCalendarDate = today;
    renderCalendar();
  });

  // ---------- Init ----------

  renderTasks();
  loadJournalDate(today);

  updateSyncButtonLabel();
  if (syncConfig) {
    initSupabaseClient();
    if (supabaseClient) pullFromRemote(false);
  }

  // ---------- Service worker ----------

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js').catch(function () { /* offline registration best-effort */ });
    });
  }
})();
