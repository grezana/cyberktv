// One ballot per handoff. Party updates refresh totals without stealing focus.
const ballot = byId('poll');
const reopenVote = byId('reopen-vote');
let ballotId, voteDeadline, voteTimer, submitted;

function standings(target, rows) {
  const previous = new Map(Array.from(target.children,row=>[row.dataset.key,{
    top:row.getBoundingClientRect().top, rank:Number(row.firstElementChild.textContent)
  }]));
  target.replaceChildren();
  let rank = 0;
  rows.forEach(({name,sum,votes},i)=>{
    const prev = rows[i-1];
    if (!prev || prev.sum * votes !== sum * prev.votes) rank = i+1;
    const row = document.createElement('div');
    row.className = 'standing';
    row.dataset.key = name.toLowerCase();
    row.classList.toggle('leading',rank===1);
    const prior = previous.get(row.dataset.key);
    const position = document.createElement('b');
    position.textContent = rank;
    const singer = document.createElement('strong');
    singer.textContent = name;
    const score = document.createElement('span');
    score.textContent = '★ '+(sum/votes).toFixed(1)+' · '+votes+(votes===1?' vote':' votes');
    row.append(position,singer,score);
    target.append(row);
    if (target.offsetWidth && (!prior || prior.rank!==rank) &&
        !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const offset = prior ? prior.top-row.getBoundingClientRect().top : 12;
      row.animate([{transform:'translateY('+offset+'px)',opacity:.55},{transform:'none',opacity:1}],
        {duration:420,easing:'ease-out'});
      if (rank===1) row.animate([{backgroundColor:'#ffcf7955'},{backgroundColor:'#ffcf7912'}],900);
    }
  });
  if (!rows.length) target.textContent = 'Waiting for the first vote';
}

function endVoting() {
  clearInterval(voteTimer);
  ballotId = null;
  submitted = false;
  ballot.close();
  reopenVote.hidden = true;
  byId('home-votes').hidden = !byId('home-leaders').childElementCount;
}

function tickVoting() {
  const left = voteDeadline-performance.now();
  if (left <= 0) return endVoting();
  byId('vote-progress').value = left;
  const time = Math.ceil(left/1000)+'s';
  byId('vote-clock').textContent = time;
  reopenVote.textContent = (submitted ? 'View results' : 'Vote now')+' · '+time;
  const next = appState.queue[0];
  byId('vote-next').textContent = next ? 'Up next · '+next.singerName+' — '+next.title : '';
}

function disableRatings(disabled) {
  for (const button of byId('vote-stars').children) button.disabled = disabled;
}
for (let stars=1;stars<=5;stars++) {
  const button = document.createElement('button');
  button.textContent = stars+' ★';
  button.setAttribute('aria-label',stars+(stars===1?' star':' stars'));
  button.onclick = ()=>{
    if (submitted || !ballotId || !socket.connected || performance.now()>=voteDeadline) return;
    submitted = true;
    disableRatings(true);
    byId('vote-receipt').textContent = 'Sending your rating…';
    socket.emit('rate',{id:ballotId,stars});
  };
  byId('vote-stars').append(button);
}
function renderVoting({poll,leaders,rating,ineligible}) {
  standings(byId('leaders'),leaders);
  standings(byId('home-leaders'),leaders);
  if (!poll || poll.remaining<=0) return endVoting();
  const fresh = ballotId !== poll.id;
  const deadline = performance.now()+poll.remaining;
  if (fresh) {
    ballotId = poll.id;
    submitted = false;
    voteDeadline = deadline;
    byId('vote-progress').max = poll.remaining;
    byId('vote-singer').textContent = poll.singer;
    byId('vote-title').textContent = poll.title;
    clearInterval(voteTimer);
    voteTimer = setInterval(tickVoting,100);
  } else voteDeadline = Math.min(deadline,voteDeadline);
  submitted = submitted || !!rating || ineligible;
  disableRatings(submitted);
  for (const [i,button] of Array.from(byId('vote-stars').children).entries()) {
    button.classList.toggle('chosen',i<rating);
  }
  byId('vote-receipt').textContent = (ineligible ? 'Your performance · View only' : rating ? 'You gave '+rating+' ★' : submitted ? 'Sending…' : 'Tap a rating')+
    ' · '+poll.count+' / '+poll.eligible+' voted';
  byId('home-votes').hidden = reopenVote.hidden = false;
  const board = byId('vote-leaders');
  byId('vote-results').hidden = !rating && !ineligible;
  if ((rating || ineligible) && poll.average != null) byId('vote-receipt').textContent += ' · Song '+poll.average.toFixed(1)+' ★';
  if (rating || ineligible) standings(board,leaders.slice(0,3));
  tickVoting();
  if (fresh && ballotId && !rating) ballot.showModal();
}
byId('skip-vote').onclick = ()=>ballot.close();
reopenVote.onclick = ()=>{if (ballotId && performance.now()<voteDeadline) ballot.showModal();};
socket.on('disconnect',endVoting);
socket.on('state-update',state=>{if (!state.transitionMs) endVoting();});
socket.on('request-error',({error})=>{if (error?.startsWith('Vote closed')) endVoting();});
