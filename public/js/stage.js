// The same layered wave artwork scales from the mobile card to the TV.
document.querySelectorAll('.soundscape').forEach((surface,index)=>{
  const lines = Array.from({length:22},(_,i)=>{
    const y = 32 + i*7;
    return '<path d="M-30 '+y+' C240 '+(420-i*10)+' 310 '+(-220+i*15)+' 570 '+(150+i*3)+' S910 '+(340-i*19)+' 1040 '+y+'"/>';
  });
  surface.innerHTML = `<svg viewBox="0 0 1000 320" preserveAspectRatio="none" fill="none">
    <defs><linearGradient id="spectrum${index}"><stop stop-color="#746aff"/>
    <stop offset=".34" stop-color="#dfa6ff"/><stop offset=".65" stop-color="#ff569e"/>
    <stop offset="1" stop-color="#ffb162"/></linearGradient></defs>
    <g stroke="url(#spectrum${index})" stroke-width="1.2">${lines.join('')}</g></svg>`;
});