// Translations. Stop and destination names always come from OASA in Greek;
// everything the app itself says is here.
(() => {
  'use strict';

  const plural = (n, one, many) => (n === 1 ? one : many);

  const STR = {
    en: {
      name: 'Is it here yet?',
      docTitle: 'Is it here yet? · Έρχεται; — bus arrivals in Athens',
      unofficialShort: 'Unofficial app · not affiliated with OASA, OSY or STASY',
      aboutParas: [
        'This is not an official app of OASA, OSY or STASY and is not affiliated with them. It is meant to help you keep track of vehicle arrivals when the screens at stops are not working or not installed, and when you are still some distance from the stop and want to plan your trip.',
        'The app uses OASA open data, which may be delayed or inaccurate. When in doubt, rely on the official information at stops and on vehicles.',
      ],
      sourcesTitle: 'Data sources:',
      sources: 'OASA telematics (real-time data) and OASA GTFS open data (scheduled services, data.gov.gr).',
      mapCreditTitle: 'Map:',
      mapCredit: '© OpenStreetMap contributors.',
      madeBy: 'Made by',
      link_website: 'Website',
      link_source: 'Source code',
      about: 'About',
      example: 'Example',
      colLine: 'Line',
      colDest: 'Destination',
      colMins: 'Min',
      langButton: 'ΕΛ',
      langLabel: 'Αλλαγή γλώσσας σε Ελληνικά',
      homeLabel: 'Back to the start screen',
      locateLabel: 'Update my location',

      introTitle: 'Is it here<br>yet?',
      introLead: 'The arrivals board of your nearest Athens bus stop, on your phone.',
      point1: 'Live arrivals while buses are being tracked',
      point2: 'Timetable times when they are not',
      point3: 'Last saved times when you are offline',
      useLocation: 'Use my location',
      locating: 'Locating…',
      tryDemo: 'Try it at Syntagma Square',
      privacy: 'Your location is only used to find stops near you. It is not stored.',
      errNoGeo: 'This browser cannot share a location. Try the demo location instead.',
      errBlocked: 'Location access is blocked. Allow it in your browser settings, or try the demo location.',
      errFailed: 'Could not get your location. Try again, or use the demo location.',

      nearest: 'Nearest stop',
      selected: 'Selected stop',
      demoLoc: 'Demo location',
      walk: (n) => n + ' min walk',
      directions: 'Directions',
      farNotice: (d) => 'The closest stop is ' + d + ' away, so you seem to be outside Athens.',
      useDemo: 'Use the demo location',
      metres: 'm',
      km: 'km',

      now: 'Now',
      min: () => 'min',
      live: 'Live',
      scheduled: 'Timetable',
      historical: 'Historical timetable',
      savedLive: 'Saved live prediction',
      savedScheduled: 'Saved timetable',
      savedHistorical: 'Saved historical timetable',
      tomorrow: 'tomorrow',
      endsHere: 'ends here',
      from: (place) => 'From ' + place,
      showMore: (n) => 'Show ' + n + ' later ' + plural(n, 'departure', 'departures'),
      otherStops: 'Other stops nearby',
      noStopsOffline: 'No connection, and no stops saved on this device yet.',
      noStops: 'No bus stops found near this location.',
      waitConnection: 'Departures will appear when the connection is back.',
      savedPassed: 'The saved departures have all passed.',
      noDepartures: 'No departures expected from this stop in the next hours.',

      stOffline: 'Offline',
      stOfflineSaved: (time) => 'No connection · showing what was saved at ' + time,
      stOfflineNone: 'No connection · nothing saved for this stop yet',
      stFinding: 'Finding the nearest stop…',
      stChecking: 'Checking departures…',
      stLive: 'Live',
      stLiveDetail: 'Real-time predictions',
      stLiveEmpty: 'Live feed is up, nothing expected soon',
      updated: (when) => 'updated ' + when,
      justNow: 'just now',
      secAgo: (s) => s + 's ago',
      minAgo: (m) => m + ' min ago',
      whyNoneTracked: 'No buses tracked here right now',
      whyDown: 'Live feed unavailable',
      stScheduled: 'Timetable',
      showingScheduled: 'showing scheduled times',
      stHistorical: 'Historical timetable',
      histDetail: (date) => 'last published timetable (ended ' + date + '), times may differ',
      stNoData: 'No data',
      stNoDataDetail: 'Live feed unavailable and no timetable for this stop',

      lgNow: 'now',
      lgLive: 'Real-time vehicle predictions from OASA telematics.',
      lgScheduled: 'Scheduled times from the current GTFS feed, for lines without a live prediction.',
      lgHistorical: 'The last published GTFS timetable, used after its validity ended. Times may have changed.',
      lgOffline: 'This device cannot reach the server and shows what it saved last.',
      lgFacts: (from, to, expired) => 'Timetable on this server: ' + from + ' – ' + to +
        (expired ? ' (ended, so it counts as historical).' : '.'),

      mapLabel: 'Map of your location and nearby stops',
      mapRecentre: 'Recentre the map',
      mapExpand: 'Enlarge the map',
      mapShrink: 'Shrink the map',
      mapYou: 'You are here',
      showOnMap: 'show the bus on the map',
      posAge: (m) => 'position ' + m + ' min old',
    },

    el: {
      name: 'Έρχεται;',
      docTitle: 'Έρχεται; · Is it here yet? — αφίξεις λεωφορείων στην Αθήνα',
      unofficialShort: 'Ανεπίσημη εφαρμογή · δεν σχετίζεται με ΟΑΣΑ, ΟΣΥ ή ΣΤΑΣΥ',
      aboutParas: [
        'Η εφαρμογή δεν αποτελεί επίσημη εφαρμογή του ΟΑΣΑ, της ΟΣΥ ή της ΣΤΑΣΥ και δεν συνδέεται με τους εν λόγω φορείς. Σκοπός της είναι να σας διευκολύνει στην ενημέρωση για τις αφίξεις των οχημάτων, όταν οι οθόνες στις στάσεις δεν λειτουργούν ή δεν υπάρχουν, αλλά και όταν βρίσκεστε ακόμη σε κάποια απόσταση από τη στάση και θέλετε να προγραμματίσετε τη μετακίνησή σας.',
        'Η εφαρμογή χρησιμοποιεί τα ανοιχτά δεδομένα του ΟΑΣΑ, τα οποία ενδέχεται να παρουσιάζουν καθυστερήσεις ή ανακρίβειες. Σε περίπτωση αμφιβολίας, δώστε προτεραιότητα στην επίσημη ενημέρωση στις στάσεις και στα οχήματα.',
      ],
      sourcesTitle: 'Πηγές δεδομένων:',
      sources: 'Τηλεματική ΟΑΣΑ (δεδομένα σε πραγματικό χρόνο) και ανοιχτά δεδομένα GTFS του ΟΑΣΑ (προγραμματισμένα δρομολόγια, data.gov.gr).',
      mapCreditTitle: 'Χάρτης:',
      mapCredit: '© Συντελεστές του OpenStreetMap.',
      madeBy: 'Δημιουργός',
      link_website: 'Ιστότοπος',
      link_source: 'Κώδικας',
      about: 'Σχετικά',
      example: 'Παράδειγμα',
      colLine: 'Γραμμή',
      colDest: 'Προορισμός',
      colMins: 'Λεπτά',
      langButton: 'EN',
      langLabel: 'Switch language to English',
      homeLabel: 'Επιστροφή στην αρχική οθόνη',
      locateLabel: 'Ενημέρωση της τοποθεσίας μου',

      introTitle: 'Έρχεται;',
      introLead: 'Η οθόνη αφίξεων της πιο κοντινής στάσης λεωφορείου στην Αθήνα, στο κινητό σας.',
      point1: 'Ζωντανές αφίξεις όσο τα λεωφορεία εντοπίζονται',
      point2: 'Ώρες προγράμματος όταν δεν εντοπίζονται',
      point3: 'Τελευταίες αποθηκευμένες ώρες όταν είστε εκτός σύνδεσης',
      useLocation: 'Χρήση της τοποθεσίας μου',
      locating: 'Εντοπισμός…',
      tryDemo: 'Δοκιμή στην πλατεία Συντάγματος',
      privacy: 'Η τοποθεσία σας χρησιμοποιείται μόνο για την εύρεση κοντινών στάσεων. Δεν αποθηκεύεται.',
      errNoGeo: 'Αυτό το πρόγραμμα περιήγησης δεν μπορεί να δώσει τοποθεσία. Δοκιμάστε τη δοκιμαστική τοποθεσία.',
      errBlocked: 'Η πρόσβαση στην τοποθεσία είναι αποκλεισμένη. Επιτρέψτε την από τις ρυθμίσεις του προγράμματος περιήγησης ή δοκιμάστε τη δοκιμαστική τοποθεσία.',
      errFailed: 'Δεν ήταν δυνατός ο εντοπισμός της τοποθεσίας σας. Δοκιμάστε ξανά ή χρησιμοποιήστε τη δοκιμαστική τοποθεσία.',

      nearest: 'Πλησιέστερη στάση',
      selected: 'Επιλεγμένη στάση',
      demoLoc: 'Δοκιμαστική τοποθεσία',
      walk: (n) => n + plural(n, ' λεπτό', ' λεπτά') + ' με τα πόδια',
      directions: 'Οδηγίες',
      farNotice: (d) => 'Η πλησιέστερη στάση απέχει ' + d + ', άρα μάλλον βρίσκεστε εκτός Αθήνας.',
      useDemo: 'Χρήση της δοκιμαστικής τοποθεσίας',
      metres: 'μ.',
      km: 'χλμ.',

      now: 'Τώρα',
      min: (n) => plural(n, 'λεπτό', 'λεπτά'),
      live: 'Ζωντανά',
      scheduled: 'Πρόγραμμα',
      historical: 'Παλαιότερο πρόγραμμα',
      savedLive: 'Αποθηκευμένη ζωντανή πρόβλεψη',
      savedScheduled: 'Αποθηκευμένο πρόγραμμα',
      savedHistorical: 'Αποθηκευμένο παλαιότερο πρόγραμμα',
      tomorrow: 'αύριο',
      endsHere: 'τερματίζει εδώ',
      from: (place) => 'Από ' + place,
      showMore: (n) => 'Εμφάνιση ' + n + plural(n, ' ακόμη αναχώρησης', ' ακόμη αναχωρήσεων'),
      otherStops: 'Άλλες κοντινές στάσεις',
      noStopsOffline: 'Χωρίς σύνδεση και χωρίς αποθηκευμένες στάσεις σε αυτή τη συσκευή.',
      noStops: 'Δεν βρέθηκαν στάσεις λεωφορείων κοντά σε αυτή την τοποθεσία.',
      waitConnection: 'Οι αναχωρήσεις θα εμφανιστούν όταν επανέλθει η σύνδεση.',
      savedPassed: 'Όλες οι αποθηκευμένες αναχωρήσεις έχουν περάσει.',
      noDepartures: 'Δεν αναμένονται αναχωρήσεις από αυτή τη στάση τις επόμενες ώρες.',

      stOffline: 'Εκτός σύνδεσης',
      stOfflineSaved: (time) => 'Χωρίς σύνδεση · εμφανίζονται όσα αποθηκεύτηκαν στις ' + time,
      stOfflineNone: 'Χωρίς σύνδεση · τίποτα αποθηκευμένο για αυτή τη στάση',
      stFinding: 'Αναζήτηση πλησιέστερης στάσης…',
      stChecking: 'Έλεγχος αναχωρήσεων…',
      stLive: 'Ζωντανά',
      stLiveDetail: 'Προβλέψεις σε πραγματικό χρόνο',
      stLiveEmpty: 'Τα ζωντανά δεδομένα λειτουργούν, δεν αναμένεται κάτι σύντομα',
      updated: (when) => 'ενημέρωση ' + when,
      justNow: 'μόλις τώρα',
      secAgo: (s) => 'πριν από ' + s + ' δευτ.',
      minAgo: (m) => 'πριν από ' + m + plural(m, ' λεπτό', ' λεπτά'),
      whyNoneTracked: 'Κανένα λεωφορείο δεν εντοπίζεται εδώ αυτή τη στιγμή',
      whyDown: 'Τα ζωντανά δεδομένα δεν είναι διαθέσιμα',
      stScheduled: 'Πρόγραμμα δρομολογίων',
      showingScheduled: 'εμφανίζονται οι προγραμματισμένες ώρες',
      stHistorical: 'Παλαιότερο πρόγραμμα',
      histDetail: (date) => 'τελευταίο δημοσιευμένο πρόγραμμα (έληξε ' + date + '), οι ώρες μπορεί να διαφέρουν',
      stNoData: 'Χωρίς δεδομένα',
      stNoDataDetail: 'Χωρίς ζωντανά δεδομένα και χωρίς πρόγραμμα για αυτή τη στάση',

      lgNow: 'τώρα',
      lgLive: 'Προβλέψεις σε πραγματικό χρόνο από την τηλεματική του ΟΑΣΑ.',
      lgScheduled: 'Προγραμματισμένες ώρες από το τρέχον GTFS, για γραμμές χωρίς ζωντανή πρόβλεψη.',
      lgHistorical: 'Το τελευταίο δημοσιευμένο πρόγραμμα GTFS, μετά τη λήξη της ισχύος του. Οι ώρες μπορεί να έχουν αλλάξει.',
      lgOffline: 'Η συσκευή δεν έχει σύνδεση με τον διακομιστή και εμφανίζει όσα αποθήκευσε τελευταία.',
      lgFacts: (from, to, expired) => 'Πρόγραμμα στον διακομιστή: ' + from + ' – ' + to +
        (expired ? ' (έχει λήξει, άρα θεωρείται παλαιότερο).' : '.'),

      mapLabel: 'Χάρτης με την τοποθεσία σας και τις κοντινές στάσεις',
      mapRecentre: 'Επανακέντρωση του χάρτη',
      mapExpand: 'Μεγέθυνση του χάρτη',
      mapShrink: 'Σμίκρυνση του χάρτη',
      mapYou: 'Βρίσκεστε εδώ',
      showOnMap: 'εμφάνιση του λεωφορείου στον χάρτη',
      posAge: (m) => 'θέση πριν από ' + m + plural(m, ' λεπτό', ' λεπτά'),
    },
  };

  function initial() {
    const forced = new URLSearchParams(location.search).get('lang');
    if (STR[forced]) return forced;
    try {
      const saved = localStorage.getItem('app:lang');
      if (STR[saved]) return saved;
    } catch (e) { /* storage blocked */ }
    const prefs = navigator.languages || [navigator.language || 'en'];
    return prefs.some((l) => /^el\b/i.test(l)) ? 'el' : 'en';
  }

  let lang = initial();

  window.I18N = {
    t(key, ...args) {
      const v = key in STR[lang] ? STR[lang][key] : STR.en[key];
      return typeof v === 'function' ? v(...args) : v;
    },
    get lang() { return lang; },
    get locale() { return lang === 'el' ? 'el-GR' : 'en-GB'; },
    get other() { return lang === 'el' ? 'en' : 'el'; },
    set(next) {
      if (!STR[next]) return;
      lang = next;
      try { localStorage.setItem('app:lang', next); } catch (e) { /* ignore */ }
    },
  };
})();
