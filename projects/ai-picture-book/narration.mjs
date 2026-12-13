// Android can treat native pause as cancel. Resume at the interrupted page,
// or at the next one if the user paused during the page-turn delay.
export function setupNarration(getReader, goTo) {
  const play = document.querySelector('#narrate');
  const halt = document.querySelector('#stop');
  const status = document.querySelector('#speech-status');
  const spread = document.querySelector('#spread');
  const position = document.querySelector('#position');
  const labels = { idle: 'よみきかせ', playing: 'ひとやすみ', paused: 'つづきから', done: 'もういちど' };
  const failed = 'こえが でませんでした。ページを めくって よめるよ。';
  let state = 'idle', active, next;

  function prepare() {
    // Start asynchronous voice discovery without queuing speech or a delayed start.
    try { window.speechSynthesis?.getVoices(); } catch { /* Retry on play. */ }
  }

  function update(mode, message = '') {
    state = mode;
    play.textContent = labels[mode];
    const reading = mode === 'playing' || mode === 'paused';
    if (!reading && document.activeElement === halt) play.focus({ preventScroll: true });
    halt.hidden = !reading;
    spread.classList.toggle('narrating', reading);
    position.setAttribute('aria-live', reading ? 'off' : 'polite');
    status.textContent = message;
  }

  function cancel() {
    const step = active;
    if (!step) return;
    // Invalidate even synchronous cancellation events and already queued callbacks.
    active = null;
    clearTimeout(step.timer);
    if (step.utterance) {
      step.utterance.onend = step.utterance.onerror = null;
      try { step.synth.cancel(); } catch { /* The engine may have gone away. */ }
    }
  }

  function stop(message) {
    cancel();
    update('idle', message);
  }

  function speak() {
    const { book } = getReader();
    const step = active = {};
    try {
      const synth = step.synth = window.speechSynthesis;
      const voice = synth?.getVoices().find(v => v.localService === true && /^ja(?:[-_]|$)/i.test(v.lang));
      if (!voice || !window.SpeechSynthesisUtterance || typeof synth.cancel !== 'function') {
        return stop('この ききで つかえる にほんごの こえが みつかりません。');
      }
      const utterance = new SpeechSynthesisUtterance(book.pages[next].text);
      utterance.voice = voice;
      if (utterance.voice !== voice) return stop(failed);
      utterance.lang = voice.lang.replace('_', '-');
      utterance.rate = .85;
      step.utterance = utterance;
      const fail = () => {
        if (active === step && step.utterance) stop(failed);
      };
      utterance.onerror = fail;
      utterance.onend = () => {
        if (active !== step || !step.utterance) return;
        clearTimeout(step.timer);
        utterance.onend = utterance.onerror = null;
        step.utterance = null;
        if (++next === book.pages.length) {
          active = null;
          update('done', 'おしまい');
          return;
        }
        step.timer = setTimeout(() => {
          if (active === step) speak();
        }, 750);
      };
      update('playing');
      goTo(next);
      step.timer = setTimeout(fail, 30000);
      synth.speak(utterance);
    } catch {
      stop(failed);
    }
  }

  function pause() {
    if (state !== 'playing') return;
    cancel();
    update('paused');
  }

  play.onclick = () => {
    const reader = getReader();
    if (!reader) return;
    if (state === 'playing') return pause();
    if (state !== 'paused') next = state === 'done' ? 0 : reader.index;
    speak();
  };
  halt.onclick = () => stop();
  document.addEventListener('freeze', pause);
  document.querySelector('#narration').hidden = false;
  return { prepare, stop };
}
