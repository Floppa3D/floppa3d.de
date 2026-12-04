/* Zeigt auf der Fehlerseite des Kontaktformulars einen festen Satz zum Grund (?grund=…).
   Es wird nie Text aus der Adresse eingesetzt, nur einer von drei festen Sätzen. */
(function () {
  var TEXTE = {
    eingabe: 'Eine Angabe fehlt oder ist zu lang bzw. keine gültige E-Mail-Adresse.',
    limit: 'Es wurden in kurzer Zeit zu viele Nachrichten gesendet. Bitte warten Sie einen Moment.',
    versand: 'Der Versand ist gerade gestört.'
  };
  var ziel = document.getElementById('kontakt-fehler-grund');
  var grund = new URLSearchParams(window.location.search).get('grund');
  if (ziel && grund && Object.prototype.hasOwnProperty.call(TEXTE, grund)) ziel.textContent = TEXTE[grund];
})();
