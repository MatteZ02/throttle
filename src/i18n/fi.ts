import type {Strings} from '../strings';

// Finnish. Same keys as English in src/strings.ts.
//
// Professional railway terms: a library entry (loco, railcar, multiple unit,
// control car or coach with a decoder) is a "kalustoyksikkö"; the collection
// is "kalusto"; a consist is a "moniajo"; a throttle is an "ajosäädin".
export const fi: Strings = {
  appName: 'Throttle',
  back: 'Takaisin',

  menu: {
    vehicles: 'Kalusto',
    drive: 'Aja',
    settings: 'Asetukset',
  },

  library: {
    title: 'Kalusto',
    pickTitle: 'Valitse kalustoyksikkö',
    entries: (count: number) =>
      count === 1 ? '1 kalustoyksikkö' : `${count} kalustoyksikköä`,
    search: 'Hae nimellä tai osoitteella',
    add: 'Lisää kalustoyksikkö',
    edit: 'Muuta järjestystä',
    done: 'Valmis',
    sortByName: 'Järjestä A–Ö',
    sortByAddress: 'Järjestä osoitteen mukaan',
    moveUp: 'Siirrä ylös',
    moveDown: 'Siirrä alas',
    empty: 'Ei kalustoa lisätty.',
    noMatches: 'Haulla ei löytynyt kalustoyksiköitä.',
    driveByAddress: 'Aja osoitteella',
    addConsist: 'Lisää moniajo',
    consistBadge: 'Moniajo',
    consistMembers: (count: number) =>
      count === 1 ? '1 kalustoyksikkö' : `${count} kalustoyksikköä`,
    loadError: 'Kalustoa ei voitu avata.',
    noPhoto: 'Ei kuvaa',
  },

  editor: {
    newTitle: 'Uusi kalustoyksikkö',
    dataTab: 'Tiedot',
    functionsTab: 'Toiminnot',
    tractionTab: 'Veto',
    timeCapture: 'Ajanotto',
    timeCaptureHint:
      'Nopeuksien sovittamiseen moniajossa. Mittaa, montako sekuntia kalustoyksiköltä kuluu saman rataosuuden ajamiseen muutamalla nopeusaskeleella. Käytä samaa osuutta kaikille. Moniajossa kukin kulkee sitten sillä askeleella, jolla se on yhtä nopea kuin ensimmäinen.',
    speedStepColumn: 'Nopeusaskel',
    secondsColumn: 'Aika (s)',
    addSpeedTime: 'Lisää mittaus',
    removeSpeedTime: 'Poista mittaus',
    photo: 'Kuva',
    takePhoto: 'Ota kuva',
    choosePhoto: 'Valitse kuva',
    removePhoto: 'Poista kuva',
    cameraDenied:
      'Sovelluksella ei ole lupaa käyttää kameraa. Salli se puhelimen asetuksista tai valitse kuva galleriasta.',
    photoFailed: 'Kuvaa ei voitu tallentaa.',
    name: 'Nimi',
    address: 'Osoite (1–10239)',
    speedSteps: 'Nopeusportaat',
    maxSpeed: 'Huippunopeus (km/h)',
    acceleration: 'Kiihtyvyys (km/h sekunnissa)',
    accelerationHint:
      'Ajokahvatila: kuinka nopeasti kalustoyksikkö kiihtyy täydellä vedolla.',
    braking: 'Hidastuvuus (km/h sekunnissa)',
    brakingHint:
      'Ajokahvatila: kuinka nopeasti kalustoyksikkö hidastuu täydellä jarrutuksella.',
    speedDisplay: 'Näytä nopeus',
    speedDisplays: {kmh: 'km/h', step: 'Nopeusporras', mph: 'mph'},
    notes: 'Muistiinpanot',
    details: 'Lisätietoja',
    fullName: 'Koko nimi',
    railway: 'Rautatie / liikennöitsijä',
    articleNumber: 'Tuotenumero',
    decoderType: 'Dekooderi',
    buildYear: 'Valmistusvuosi',
    save: 'Tallenna',
    cancel: 'Peruuta',
    duplicate: 'Monista',
    delete: 'Poista kalustoyksikkö',
    deleteTitle: 'Poistetaanko kalustoyksikkö?',
    deleteMessage: (name: string) =>
      `”${name}” sekä sen toiminnot ja kuva poistetaan. Tätä ei voi perua.`,
    deleteConfirm: 'Poista',
    keep: 'Säilytä',
    discardTitle: 'Hylätäänkö muutokset?',
    discardMessage: 'Kalustoyksikköön tehtyjä muutoksia ei ole tallennettu.',
    discard: 'Hylkää',
    keepEditing: 'Jatka muokkausta',
    copyName: (name: string) => `${name} (kopio)`,
    notFound: 'Tätä kalustoyksikköä ei ole enää.',
    saveFailed: 'Kalustoyksikköä ei voitu tallentaa.',
    functionsHint:
      'Muuta toimintoa napauttamalla sitä, tai lisää toiminto napauttamalla tyhjää paikkaa. Sivut ovat samat kuin ajonäkymässä.',
    problems: {
      nameMissing: 'Anna nimi.',
      addressInvalid: 'Anna osoite väliltä 1–10239.',
      maxSpeedInvalid: 'Anna huippunopeus väliltä 1–500 km/h.',
      accelerationInvalid: 'Anna kiihtyvyys väliltä 0,1–100 km/h sekunnissa.',
      brakingInvalid: 'Anna hidastuvuus väliltä 0,1–100 km/h sekunnissa.',
      functionNumberInvalid: 'Toiminnon numeron on oltava väliltä 0–31.',
      functionNumberDuplicate:
        'Kutakin toimintonumeroa voi käyttää vain kerran.',
      functionSlotInvalid: 'Toiminto on toimintosivujen ulkopuolella.',
      functionSlotDuplicate: 'Kaksi toimintoa on samassa paikassa.',
      speedTimeInvalid:
        'Jokaisessa mittauksessa on oltava nopeusaskel väliltä 1–suurin askel ja yli 0 sekunnin aika.',
      speedTimeDuplicate: 'Kunkin nopeusaskeleen voi mitata vain kerran.',
    },
  },

  importer: {
    title: 'Tuonti Rocon Z21-sovelluksesta',
    menuEntry: 'Tuo Roco-sovelluksesta',
    intro:
      'Tee Rocon Z21-sovelluksessa vienti (export) ja siirrä .z21-tiedosto tähän laitteeseen, esimerkiksi tallentamalla se Tiedostoihin tai lähettämällä se sähköpostilla. Valitse tiedosto sitten tästä.',
    choose: 'Valitse vientitiedosto',
    reading: 'Luetaan tiedostoa…',
    invalid:
      'Tiedostoa ei voitu lukea. Valitse Rocon Z21-sovelluksesta viety .z21-tiedosto.',
    found: (file: string, locos: number, consists: number) =>
      `${file}: ${locos === 1 ? '1 kalustoyksikkö' : `${locos} kalustoyksikköä`} ja ${
        consists === 1 ? '1 moniajo' : `${consists} moniajoa`
      }.`,
    duplicatesTitle: (count: number) =>
      count === 1
        ? '1 kalustoyksikön osoite on jo kalustossasi'
        : `${count} kalustoyksikön osoite on jo kalustossasi`,
    allDuplicates: 'Kaikille kerralla',
    choices: {skip: 'Ohita', replace: 'Korvaa', keepBoth: 'Pidä molemmat'},
    choiceHints: {
      skip: 'Pidä oma kalustoyksikkösi; tätä ei tuoda.',
      replace: 'Korvaa oma kalustoyksikkösi tuodulla.',
      keepBoth: 'Tuo se uutena kalustoyksikkönä samalla osoitteella.',
    },
    existing: (name: string) => `Kalustossasi: ${name}`,
    wagon: 'Vaunu, tuodaan kalustoyksikkönä',
    summary: (
      added: number,
      replaced: number,
      skipped: number,
      consists: number,
    ) =>
      `Kalustoyksiköitä lisätään ${added}, korvataan ${replaced} ja ohitetaan ${skipped}. Moniajoja lisätään ${consists}.`,
    stepsNote:
      'Roco-sovellus ei tallenna nopeusportaita, joten tuodut kalustoyksiköt saavat 128 porrasta. Voit muuttaa tämän kunkin kalustoyksikön tiedoista.',
    start: 'Tuo',
    importing: 'Tuodaan… Jos kuvia on paljon, tämä voi kestää noin minuutin.',
    doneTitle: 'Tuonti valmis',
    done: (
      added: number,
      replaced: number,
      skipped: number,
      consists: number,
    ) =>
      `Kalustoyksiköitä lisätty ${added}, korvattu ${replaced} ja ohitettu ${skipped}. Moniajoja lisätty ${consists}.`,
    problemsTitle: 'Tuomatta jääneet tai muutetut',
    issues: {
      invalidAddress: (name: string, address: number | null) =>
        `${name}: osoite ${address ?? 'puuttuu'} ei ole kelvollinen DCC-osoite.`,
      unsupportedType: (name: string) =>
        `${name}: tämän tyyppistä kalustoa ei tueta.`,
      missingPhoto: (name: string) => `${name}: kuva puuttuu tiedostosta.`,
      unknownIcon: (name: string, icon: string) =>
        `${name}: toimintokuvake ”${icon}” on tuntematon, joten toiminto näytetään numerona.`,
      functionSkipped: (name: string, number: number) =>
        `${name}: toimintoa F${number} ei voitu sijoittaa.`,
      missingMember: (name: string) =>
        `${name}: moniajon kalustoyksikkö puuttuu tiedostosta.`,
      failed: (name: string) => `${name}: ei voitu tallentaa.`,
    },
    toLibrary: 'Näytä kalusto',
  },

  consistEditor: {
    newTitle: 'Uusi moniajo',
    name: 'Nimi',
    members: 'Kalustoyksiköt edestä taakse',
    membersHint:
      'Ensimmäinen kalustoyksikkö on johtava: sen toiminnot ja nopeus näytetään ajettaessa.',
    addMember: 'Lisää kalustoyksikkö',
    chooseMember: 'Valitse lisättävä kalustoyksikkö',
    noLocosLeft: 'Koko kalusto on jo tässä moniajossa.',
    reversed: 'Kytketty toisin päin',
    reversedHint:
      'Tämä kalustoyksikkö ajaa muihin nähden vastakkaiseen suuntaan.',
    speedOffset: 'Nopeusero',
    speedOffsetValue: (offset: number, steps: number) =>
      `${offset > 0 ? '+' : ''}${offset} / ${steps} nopeusporrasta`,
    speedOffsetHint:
      'Tekee tästä kalustoyksiköstä hieman nopeamman tai hitaamman, jotta kaikki kulkevat samaa nopeutta. Ei koskaan liikuta seisovaa junaa.',
    speedMatched:
      'Nopeus sovitettu ensimmäiseen ajanoton (Veto-välilehti) perusteella. Nopeusero lisätään siihen.',
    slower: 'Hitaammin',
    faster: 'Nopeammin',
    slowerSymbol: '−',
    fasterSymbol: '+',
    moveUp: 'Siirrä junassa eteenpäin',
    moveDown: 'Siirrä junassa taaksepäin',
    removeMember: 'Poista moniajosta',
    delete: 'Poista moniajo',
    deleteTitle: 'Poistetaanko moniajo?',
    deleteMessage: (name: string) =>
      `”${name}” poistetaan. Sen kalustoyksiköt jäävät kalustoon.`,
    notFound: 'Tätä moniajoa ei ole enää.',
    problems: {
      nameMissing: 'Anna nimi.',
      membersMissing: 'Lisää vähintään yksi kalustoyksikkö.',
      memberDuplicate: 'Sama kalustoyksikkö voi olla moniajossa vain kerran.',
      offsetInvalid: 'Nopeuseron on oltava väliltä −30…+30.',
    },
  },

  functionEditor: {
    title: (number: number) => `Toiminto F${number}`,
    addHere: 'Lisää toiminto tähän',
    number: 'Toiminnon numero (0–31)',
    numberTaken: 'Tämä numero on jo toisen toiminnon käytössä.',
    name: 'Nimi (valinnainen)',
    icon: 'Kuvake',
    momentary: 'Hetkellinen',
    momentaryHint:
      'Päällä vain niin kauan kuin painiketta painetaan, esim. äänimerkki.',
    remove: 'Poista toiminto',
    done: 'Valmis',
    allNumbersUsed: 'Kaikki 32 toimintonumeroa ovat käytössä.',
  },

  functionIcons: {
    none: 'Pelkkä numero',
    light: 'Valot',
    headlight: 'Ajovalot',
    lowBeam: 'Himmennetyt valot',
    tailLight: 'Takavalot',
    cabLight: 'Ohjaamon valot',
    interiorLight: 'Sisävalaistus',
    lightsOff: 'Valot pois',
    ditchLight: 'Lisävalot',
    shuntingLight: 'Vaihtotyövalo',
    beacon: 'Varoitusvalo',
    destination: 'Määränpääkilpi',
    sound: 'Ääni',
    horn: 'Torvi',
    hornLow: 'Matala torvi',
    airHorn: 'Kaksisävelinen torvi',
    whistle: 'Pilli',
    whistleShort: 'Lyhyt pilli',
    bell: 'Kello',
    announcement: 'Kuulutus',
    guard: 'Konduktööri',
    radio: 'Radio',
    music: 'Musiikki',
    mute: 'Mykistys',
    volumeUp: 'Äänenvoimakkuus +',
    volumeDown: 'Äänenvoimakkuus −',
    railJoints: 'Kiskojatkokset',
    curveSqueal: 'Kaarrekirskunta',
    buffers: 'Puskimet',
    engine: 'Moottori',
    mainSwitch: 'Pääkatkaisija',
    battery: 'Akku',
    generator: 'Generaattori',
    brake: 'Jarru',
    handbrake: 'Käsijarru',
    dynamicBrake: 'Sähköjarru',
    brakeTest: 'Jarrukoe',
    compressor: 'Kompressori',
    pump: 'Pumppu',
    gear: 'Vaihteenvaihto',
    fuel: 'Polttoaine',
    fan: 'Tuuletin',
    sand: 'Hiekoitus',
    smoke: 'Savu',
    steam: 'Höyry',
    firebox: 'Tulipesä',
    coal: 'Hiilen lapiointi',
    water: 'Vesi',
    pantograph: 'Virroitin',
    doorOpen: 'Ovet auki',
    doorClose: 'Ovet kiinni',
    heating: 'Lämmitys',
    airCon: 'Ilmastointi',
    toilet: 'WC',
    couple: 'Kytkentä',
    uncouple: 'Irrotus',
    shunting: 'Vaihtotyö',
    momentum: 'Ajohitaus',
    crane: 'Nosturi',
    hook: 'Koukku',
    magnet: 'Magneetti',
    rotateLeft: 'Käännä vasemmalle',
    rotateRight: 'Käännä oikealle',
    up: 'Ylös',
    down: 'Alas',
    wiper: 'Pyyhkimet',
    timer: 'Ajastin',
    generic: 'Muu',
  },

  connection: {
    connected: 'Yhdistetty',
    connecting: 'Yhdistetään…',
    reconnecting: 'Keskusyksikkö ei vastaa, yritetään uudelleen…',
    disconnected: 'Ei yhteyttä',
    connectedShort: 'Yhteys',
    connectingShort: 'Odota',
    disconnectedShort: 'Irti',
    weak: 'Heikko yhteys: keskusyksikön vastauksia puuttuu',
    weakShort: 'Heikko',
    localNetworkDenied:
      'Throttle ei saa käyttää paikallisverkkoa, joten se ei tavoita keskusyksikköä. Salli Throttlelle ”Lähellä olevat laitteet” tai paikallisverkon käyttö puhelimen asetuksista.',
    openSettings: 'Avaa asetukset',
    locked:
      'Tämä z21 start on lukittu. Sovelluksilla ajamiseen tarvitaan Rocon Z21 WLAN -avauskoodi.',
  },

  stop: {
    label: 'STOP',
    accessibilityHint: {
      emergencyStopThenPowerOff:
        'Pysäyttää kaikki junat. Kaksi nopeaa napautusta katkaisee myös ajovirran.',
      emergencyStopOnly: 'Pysäyttää kaikki junat. Ajovirta pysyy päällä.',
      powerOff: 'Katkaisee ajovirran.',
    },
    notConnected: 'Ei yhteyttä: STOP ei tavoita rataa.',
  },

  track: {
    normal: 'Ajovirta päällä',
    emergencyStop: 'Hätäpysäytys: kaikki junat pysäytetty',
    powerOff: 'Ajovirta on katkaistu',
    shortCircuit: 'OIKOSULKU: ajovirta on katkaistu',
    programming: 'Ohjelmointitila',
    unknown: 'Radan tila ei tiedossa',
    short: {
      emergencyStop: 'SEIS',
      powerOff: 'POIS',
      shortCircuit: 'OIKOSULKU',
      programming: 'OHJ.',
    },
    resumeHint: 'Jatka napauttamalla. Junat jatkavat aiemmilla nopeuksillaan.',
    powerOnHint:
      'Kytke ajovirta napauttamalla. Junat jatkavat aiemmilla nopeuksillaan.',
  },

  drive: {
    title: 'Aja',
    loco: 'Kalustoyksikkö',
    address: 'Osoite',
    speedStep: 'Porras',
    of: '/',
    speed: 'Nopeus',
    setForward: 'Aja eteenpäin',
    setReverse: 'Aja taaksepäin',
    locoStop: 'STOP',
    locoStopHint: 'Pysäyttää tämän kalustoyksikön heti.',
    waitingForLoco: 'Odotetaan keskusyksikköä…',
    shared: 'Ohjataan myös muualta',
    sharedHint: 'Myös toinen ajosäädin ohjaa tätä kalustoyksikköä.',
    functions: 'Toiminnot',
    function: 'Toiminto',
    functionLetter: 'F',
    chooseLoco: 'Valitse kalustoyksikkö',
    chooseLocoTitle: 'Osoite',
    speedSteps: 'Nopeusportaat',
    invalidAddress: 'Anna osoite väliltä 1–10239.',
    use: 'Aja',
    cancel: 'Peruuta',
    addressPrefix: '#',
    pages: ['C I', 'C II', 'C III'],
    pageRange: (first: number, last: number) =>
      `C ${['I', 'II', 'III'][first]}–${['I', 'II', 'III'][last]}`,
    page: (number: number) => `Toimintosivu ${number}`,
    speedUnits: {kmh: 'km/h', mph: 'mph'},
    library: 'Valitse kalustosta',
    recent: 'Viimeksi ajetut',
    allVehicles: 'Koko kalusto',
    switchTo: (name: string) => `Aja: ${name}`,
    current: 'Ajossa nyt',
    addressOnly: (address: number) => `Osoite ${address}`,
    changeAddressHint: 'Avaa ikkunan, jossa voit vaihtaa osoitteen.',
    powerHandle: 'Ajokahva',
    handleState: (percent: number) =>
      percent > 0
        ? `Veto ${percent} %`
        : percent < 0
          ? `Jarrutus ${-percent} %`
          : 'Rullaus',
    handleStopped: 'Pysähdyksissä',
    noLoco: 'Tälle ajosäätimelle ei ole valittu kalustoyksikköä.',
    consistEmpty:
      'Tässä moniajossa ei ole kalustoyksiköitä. Lisää niitä Kalusto-näkymässä.',
    members: 'Moniajon kalustoyksiköt',
    memberFunctions: (name: string) => `Näytä toiminnot: ${name}`,
    conflictTitle: 'Kalustoyksikkö on jo ajossa',
    conflictMessage: (addresses: number[]) =>
      `${addresses.length === 1 ? 'Kalustoyksikkö' : 'Kalustoyksiköt'} ${addresses.join(', ')} ${
        addresses.length === 1 ? 'on' : 'ovat'
      } myös toisella ajosäätimellä. Jos kalustoyksikköä ajetaan samaan aikaan yksin ja moniajossa, se voi kulkea väärään suuntaan.`,
    driveAnyway: 'Aja silti',
  },

  settings: {
    title: 'Asetukset',
    connectionSection: 'Keskusyksikkö',
    host: 'IP-osoite',
    port: 'Portti',
    connect: 'Yhdistä',
    disconnect: 'Katkaise yhteys',
    status: 'Tila',
    device: 'Laite',
    firmware: 'laiteohjelmisto',
    deviceUnknown: 'Ei tiedossa',
    invalidPort: 'Anna portti väliltä 1–65535.',
    stopSection: 'STOP-painike',
    stopModes: {
      emergencyStopThenPowerOff: {
        title: 'Hätäpysäytys, kaksoisnapautus: virta pois',
        detail:
          'Yksi napautus pysäyttää kaikki junat. Kaksi nopeaa napautusta katkaisee myös ajovirran.',
      },
      emergencyStopOnly: {
        title: 'Vain hätäpysäytys',
        detail: 'Pysäyttää kaikki junat. Ajovirta pysyy päällä.',
      },
      powerOff: {
        title: 'Ajovirta pois',
        detail: 'Jokainen napautus katkaisee ajovirran.',
      },
    },
    driveModeSection: 'Ajotapa',
    driveModes: {
      speed: {
        title: 'Nopeuden säätö',
        detail: 'Liukusäädin asettaa nopeuden suoraan.',
      },
      powerHandle: {
        title: 'Ajokahva',
        detail:
          'Keskellä rullaus, ylhäällä veto, alhaalla jarrutus, kunkin kalustoyksikön kiihtyvyydellä ja hidastuvuudella. STOP toimii samoin kuin muutenkin.',
      },
    },
    vehicleBarSection: 'Ajonäkymän alapalkki',
    vehicleBarModes: {
      recent: {
        title: 'Viimeksi ajetut',
        detail: 'Viimeksi ajettu kalustoyksikkö ensimmäisenä.',
      },
      all: {
        title: 'Koko kalusto',
        detail: 'Kaikki kalustoyksiköt samassa järjestyksessä kuin kalustossa.',
      },
    },
    languageSection: 'Kieli',
    languageSystem: (language: string) => `Puhelimen kieli (${language})`,
    developerSection: 'Kehittäjille',
    connectionTest: 'Yhteystesti ja protokollaloki',
  },

  hardware: {
    0x200: 'Z21 (musta, 2012)',
    0x201: 'Z21 (musta, 2013)',
    0x202: 'SmartRail',
    0x203: 'z21 (valkoinen)',
    0x204: 'z21 start',
    0x211: 'Z21 XL',
    unknown: 'Tuntematon keskusyksikkö',
  },

  controlStation: {
    title: 'Ohjauspaikka',
    settingsButton: 'Yhteys ohjauspaikkaan',
    intro:
      'Throttle voi näyttää, mitä ohjauspaikka (Lever) tietää: linjasi, miten sen vaihteet ja opastimet ovat, ja miksi juna pidätetään. Throttle lähettää kuljettajan nimen ja kaluston tiedot vain ohjauspaikalle radan omassa verkossa.',
    enabled: 'Yhteys ohjauspaikkaan',
    enabledDetail:
      'Oletuksena pois. Ajaminen toimii samoin, oli yhteys päällä tai ei.',
    host: 'Ohjauspaikan IP-osoite',
    port: 'Portti',
    driverName: 'Kuljettajan nimi (vapaaehtoinen)',
    driverNameHint: 'Näkyy ohjauspaikan junakortilla.',
    save: 'Tallenna',
    invalidHost: 'Anna ohjauspaikan IP-osoite.',
    invalidPort: 'Anna portti väliltä 1–65535.',
    shareSection: 'Mitä jaetaan',
    share: {
      locoInfo: {
        title: 'Kaluston tiedot',
        detail:
          'Kalustoluettelon yksiköiden nimi, nopeusportaat, huippunopeus, kiihtyvyys ja hidastuvuus.',
      },
      locoState: {
        title: 'Ajotila',
        detail: 'Ajamiesi yksiköiden nopeus ja suunta.',
      },
      functions: {
        title: 'Toiminnot',
        detail: 'Mitkä toiminnot ovat päällä.',
      },
    },
    rememberLines: {
      title: 'Muista viimeisin linja',
      detail:
        'Kullekin kalustoyksikölle, moniajolle tai osoitteelle, rataprojektikohtaisesti.',
    },
    advancedSection: 'Lisäasetukset',
    advanced: {
      helloIntervalS: 'Tervehdysväli (s)',
      staleAfterS: '”Ei tietoja” näytetään (s) jälkeen',
      retryMinS: 'Uusintayritysten väli alkaen (s)',
      retryMaxS: 'Uusintayritysten väli enintään (s)',
      stateRatePerS: 'Ajotilaviestejä yksikköä kohden sekunnissa',
    },
    invalidNumber: (min: number, max: number) =>
      `Anna kokonaisluku väliltä ${min}–${max}.`,
    restoreDefaults: 'Palauta oletukset',
    deviceId: 'Tämän puhelimen tunnus',
    noDeviceId: 'Ei tunnusta (tästä versiosta puuttuu satunnaislukulähde)',
    status: 'Tila',
    states: {
      off: 'Pois',
      noHost: 'Pois: IP-osoitetta ei ole annettu',
      noDeviceId: 'Pois: puhelimella ei ole tunnusta',
      trying: 'Ohjauspaikka ei vastaa',
      socket: 'Verkkoyhteyttä ei voitu avata',
      connected: 'Yhdistetty',
      stale: (seconds: number) => `Ei tietoja ${seconds} s`,
      updateThrottle:
        'Päivitys tarpeen: tämä Throttle on ohjauspaikkaa vanhempi',
      updateLever:
        'Päivitys tarpeen: ohjauspaikka (Lever) on tätä Throttlea vanhempi',
      notAllowed: 'Ohjauspaikka ei hyväksy tätä puhelinta',
      tooManyClients: 'Ohjauspaikkaan on yhdistetty liian monta puhelinta',
    },
    lever: (version: string) => `Lever ${version}`,
    project: (name: string, shortId: string) => `Projekti ${name} (${shortId})`,
    protocol: (version: string) => `Protokolla ${version}`,
    heard: (seconds: number) => `Viimeksi kuultu ${seconds} s sitten`,
    centralUnit: {
      connected: 'Sen keskusyksikkö on yhdistetty',
      interrupted: 'Sen yhteys keskusyksikköön on katkonainen',
      lost: 'Sen yhteys keskusyksikköön on poikki',
    },
  },

  debug: {
    title: 'Yhteystesti',
    host: 'Keskusyksikön IP-osoite',
    hostHint:
      'Android-emulaattori: käytä osoitetta 10.0.2.2 tavoittaaksesi tämän tietokoneen palvelimen.',
    port: 'Portti',
    connect: 'Yhdistä',
    disconnect: 'Katkaise',
    connection: 'Yhteys',
    track: 'Rata',
    device: 'Keskusyksikkö',
    deviceUnknown: 'Ei laitetietoja',
    firmware: 'laiteohjelmisto',
    lockCode: 'lukituskoodi',
    requestStatus: 'Kysy tila',
    powerOn: 'Ajovirta päälle',
    powerOff: 'Ajovirta pois',
    stop: 'STOP',
    loco: 'Kalustoyksikkö',
    locoAddress: 'Kalustoyksikön osoite',
    watch: 'Seuraa',
    noLocoInfo: 'Ei kalustoyksikön tietoja',
    reverse: 'Vaihda suuntaa',
    light: 'F0',
    locoStop: 'Kalustoyksikön pysäytys',
    busy: 'varattu',
    log: 'Protokollaloki',
    logEnabled: 'Kirjaa datasetit',
    clearLog: 'Tyhjennä loki',
    linkLog: 'Ohjauspaikan yhteys',
    linkState: 'Yhteys',
  },
};
