/* Decide whether this device is the TV, a player, or hasn't chosen yet. */
(function main() {
  InstallHelp.init();
  const local = keepParams();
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
  $('#goHost').onclick = () => { if (!askVoucher()) location.search = '?host' + local; };
  $('#goJoin').onclick = () => { location.search = '?join' + local; };
})();

/* Carried from the start screen to the TV or player page: ?local, and a test's pretend
   voice Worker (?worker=, only used on this computer: see Family.url). */
function keepParams() {
  return (LOCAL_MODE ? '&local' : '') + (PARAMS.has('worker') ? '&worker=' + encodeURIComponent(PARAMS.get('worker')) : '');
}

/* Beta test: a first-time TV with the laptop's own voice is disappointing. So the first
   time someone chooses "This is the TV screen", ask about a Voice Voucher before
   anything else. Not when it can't help: no voice Worker, a voucher already in, or the
   TV's own Azure or ElevenLabs key. "No voucher" is remembered; the TV's
   "Got a Voice Voucher?" button stays for later. */
function askVoucher() {
  const local = keepParams();
  const ownKey = !!(store.get('bdg-azure', null)?.key || store.get('bdg-eleven', null)?.key);
  if (!Family.available() || store.get('bdg-family', null)?.pass || ownKey || store.get('bdg-voucher-asked', false)) return false;
  $('#app').innerHTML = `
    <div class="landing">
      <h1>🎙️ Got a Voice Voucher?</h1>
      <p class="voucher-ask">A Voice Voucher gives the TV a warm, natural voice to read the questions,
        much nicer than the laptop's own. If someone gave you one, type it in first.</p>
      <div class="choices">
        <button class="choice" id="voucherYes"><span class="big">🎟️</span>Yes, I have one
          <small>Type it in on the next screen</small></button>
        <button class="choice" id="voucherNo"><span class="big">🔈</span>No voucher
          <small>Carry on with the laptop's voice. You can add one later in Settings.</small></button>
      </div>
      ${versionHtml()}
    </div>`;
  $('#voucherYes').onclick = () => { location.search = '?host&voucher' + local; };
  $('#voucherNo').onclick = () => { store.set('bdg-voucher-asked', true); location.search = '?host' + local; };
  $('#voucherYes').focus();
  return true;
}
