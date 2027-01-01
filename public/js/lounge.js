// The lounge uses the TV's existing Web Audio context and a separate level control.
const lounge = (() => {
  let bus, timer, mode, nextBeat, step, birthday, birthdayTimer;
  const notes = [60,60,62,60,65,64,60,60,62,60,67,65,60,60,72,69,65,64,62,70,70,69,65,67,65];
  const lengths = [0.75,0.25,1,1,1,2,0.75,0.25,1,1,1,2,0.75,0.25,1,1,1,1,2,0.75,0.25,1,1,1,2];
  const chords = [[48,55,59,64,67],[45,52,55,60,64],[41,48,52,57,60],[43,50,53,59,62],
    [40,47,50,55,59],[45,52,55,60,64],[38,45,48,53,57],[43,50,53,57,62]];

  function note(midi, when, duration, gain, type='sine') {
    const osc = audioCtx.createOscillator(), env = audioCtx.createGain();
    osc.type = type;
    osc.frequency.value = 440 * 2 ** ((midi-69)/12);
    env.gain.setValueAtTime(0,when);
    env.gain.linearRampToValueAtTime(gain,when+0.04);
    env.gain.exponentialRampToValueAtTime(0.0001,when+duration);
    osc.connect(env).connect(bus);
    osc.start(when);
    osc.stop(when+duration+0.02);
  }
  function schedule() {
    if (!mode) return;
    if (nextBeat < audioCtx.currentTime) nextBeat = audioCtx.currentTime+0.02;
    while (nextBeat < audioCtx.currentTime+0.4) {
      if (mode === 'birthday') {
        if (step >= notes.length) return;
        const length = lengths[step]*0.43;
        note(notes[step],nextBeat,length+0.32,0.42,'triangle');
        note(notes[step]+12,nextBeat,length+0.1,0.1);
        nextBeat += length;
      } else {
        const chord = chords[Math.floor(step/8)%chords.length];
        if (step%8 === 0) {
          note(chord[0]-12,nextBeat,3.6,0.25);
          chord.forEach((n,i)=>note(n,nextBeat+i*0.028,3.6,0.12));
        }
        const pick = [3,4,2,3,1,2,4,3][step%8];
        if (step%8 !== 6) note(chord[pick]+12,nextBeat,1.4,0.08);
        nextBeat += 0.375;
      }
      step++;
    }
  }
  function fadeOut() {
    clearInterval(timer);
    if (bus) {
      const old = bus;
      old.gain.setTargetAtTime(0,audioCtx.currentTime,0.055);
      setTimeout(()=>old.disconnect(),450);
    }
    bus = mode = null;
  }
  function update() {
    const playing = !!state.currentSong;
    document.body.classList.toggle('ambient',state.ambient !== false && !playing);
    if (playing || !socket.connected) endBirthday();
    const celebrating = !document.getElementById('birthday-stage').hidden;
    const volume = (state.idleVolume ?? 22)/100;
    const desired = !playing && audioUnlocked && socket.connected && roomCode && volume > 0
      ? (celebrating ? 'birthday' : 'lounge') : null;
    if (desired !== mode) {
      fadeOut();
      if (desired) {
        mode = desired;
        bus = audioCtx.createGain();
        bus.gain.value = 0;
        bus.connect(audioCtx.destination);
        nextBeat = audioCtx.currentTime+0.03;
        step = 0;
        schedule();
        timer = setInterval(schedule,120);
      }
    }
    if (bus) bus.gain.setTargetAtTime(volume,audioCtx.currentTime,0.1);
    checkBirthday();
  }
  function endBirthday() {
    clearTimeout(birthdayTimer);
    document.getElementById('birthday-stage').hidden = true;
    document.body.classList.remove('celebrating');
  }
  function checkBirthday() {
    if (!birthday || birthday.played || state.currentSong || !audioUnlocked || !socket.connected) return;
    const now = new Date();
    const date = new Date(now.getTime()-now.getTimezoneOffset()*60000).toISOString().slice(0,10);
    if (birthday.date === date) socket.emit('birthday-due',birthday.id);
  }
  socket.on('birthday-plan', plan => {
    birthday = plan;
    endBirthday();
    update();
  });
  socket.on('celebrate', ({name}) => {
    if (state.currentSong) return;
    if (birthday) birthday.played = true;
    document.getElementById('honoree').textContent = name;
    document.getElementById('birthday-stage').hidden = false;
    document.body.classList.add('celebrating');
    showEmojiPop('⭐',12);
    showEmojiPop('❤️',9);
    update();
    birthdayTimer = setTimeout(()=>{endBirthday();update();},12500);
  });
  socket.on('room-created', packet => {
    birthday = packet.birthday;
    update();
  });
  socket.on('state-update', update);
  socket.on('disconnect', update);
  socket.on('idle-settings', settings=>{Object.assign(state,settings);update();});
  setInterval(checkBirthday,15000);
  return {update, get mode(){return mode;}};
})();
window.addEventListener('audio-ready',lounge.update);
