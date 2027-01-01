// Finish on the activated TV page so the music can use the existing audio context.
window.addEventListener('audio-ready',()=>loadReaction('awards'));

function runCeremony(awards) {
  const dialog = document.getElementById('ceremony');
  const winner = document.getElementById('winner');
  const steps = dialog.querySelector('.gala-steps');
  const ribbons = dialog.querySelector('.ribbons');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const duration = 10000;
  const timers = [];
  let source, finished = false;
  function finish() {
    if (finished) return;
    finished = true;
    timers.forEach(clearTimeout);
    source?.stop();
    location.reload();
  }
  document.getElementById('skip-awards').onclick = finish;
  dialog.addEventListener('cancel',finish,{once:true});
  timers.push(setTimeout(finish,duration));
  dialog.showModal();

  function celebrate() {
    if (reduce) return;
    ribbons.replaceChildren();
    const colors = ['#ffbc74','#fff1af','#ff77aa','#a893ff','#68efdb'];
    for (let i=0;i<72;i++) {
      const piece = document.createElement('i');
      piece.style.background = colors[i%colors.length];
      piece.style.left = Math.random()*100+'%';
      ribbons.append(piece);
      const drift = Math.random()*30-15;
      piece.animate([
        {transform:'translateY(-5vh) rotate(0deg)'},
        {transform:'translate('+drift+'vw,110vh) rotateX(720deg) rotateZ(540deg)'}
      ],{duration:2600+Math.random()*1700,delay:Math.random()*650,fill:'both'});
    }
  }
  function reveal(award,index) {
    const label = document.createElement('div');
    label.textContent = award.label;
    const names = document.createElement('strong');
    names.textContent = award.names.join('  ·  ');
    const detail = document.createElement('span');
    detail.textContent = award.detail;
    winner.replaceChildren(label,names,detail);
    steps.children[index].classList.add('lit');
    if (!reduce) {
      names.animate([{opacity:0,transform:'translateY(.3em) scale(.94)'},{opacity:1,transform:'none'}],
        {duration:650,delay:550,fill:'backwards',easing:'ease-out'});
      detail.animate([{opacity:0},{opacity:1}],{duration:450,delay:950,fill:'backwards'});
      timers.push(setTimeout(celebrate,850));
      if (names.scrollHeight>names.clientHeight) {
        const distance = names.scrollHeight-names.clientHeight;
        const start = performance.now()+1300;
        function scroll(now) {
          if (finished || !names.isConnected) return;
          const progress = Math.min(1,Math.max(0,(now-start)/(duration/awards.length-1900)));
          names.scrollTop = distance*progress;
          if (progress<1) requestAnimationFrame(scroll);
        }
        requestAnimationFrame(scroll);
      }
    }
  }
  awards.forEach(()=>steps.append(document.createElement('i')));
  awards.forEach((award,index)=>timers.push(setTimeout(()=>reveal(award,index),duration*index/awards.length)));
  if (audioUnlocked && effectLevel && !state.isMuted) {
    loadReaction('awards').then(buffer=>{
      if (!buffer || finished) return;
      source = audioCtx.createBufferSource();
      source.buffer = buffer;
      source.connect(reactionBus);
      source.start();
    });
  }
}