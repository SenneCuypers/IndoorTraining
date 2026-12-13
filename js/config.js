/* Rollenroutes – instellingen voor iedereen die de app gebruikt.
 *
 * Gedeelde routes via Google Drive (zie README.md, stap 4):
 *  - driveFolder:  de link naar je gedeelde Drive-map, bv. 'https://drive.google.com/drive/folders/1AbC...'
 *  - googleApiKey: je Google API-sleutel (beperkt tot jouw github.io-adres en de Google Drive API)
 *
 * Laat beide leeg om geen Drive-map te gebruiken.
 */
window.RR = window.RR || {};
window.RR.config = {
  driveFolder: '',
  googleApiKey: '',
  /* Inloggen met Google (eigen routes en instellingen in je eigen Drive). Openbare client-ID: geen geheim. */
  googleClientId: '966873334939-hsm0ffc8hlpsh97btcfm13keaievs3vq.apps.googleusercontent.com'
};
