/* Decide whether this device is the TV, a player, or hasn't chosen yet. */
(function main() {
  InstallHelp.init();
  const local = LOCAL_MODE ? '&local' : '';
  if (PARAMS.has('host')) return Host.start();
  if (PARAMS.has('join')) return Player.start(PARAMS.get('join'));

  $('#app').innerHTML = `
    <div class="landing">
      <h1>🎄 ${esc(familyTitle())}</h1>
      <div class="choices">
        <button class="choice" id="goHost"><span class="big">📺</span>This is the TV screen
          <small>Use this on the laptop plugged into the TV</small></button>
        <button class="choice" id="goJoin"><span class="big">📱</span>I'm playing
          <small>Phones, iPad or laptops — one each</small></button>
      </div>
      ${InstallHelp.buttonHtml()}
      ${versionHtml()}
    </div>`;
  $('#goHost').onclick = () => { location.search = '?host' + local; };
  $('#goJoin').onclick = () => { location.search = '?join' + local; };
})();
