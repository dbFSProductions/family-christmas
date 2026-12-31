/*
 * Where the family is: which questions suit them (⚙️ Settings on the TV, "Questions for").
 *
 *   🇬🇧 UK         every question.
 *   🌍 Worldwide  leaves out the very British ones (listed below), for families
 *                 anywhere else.
 *   Catalunya     the same as Worldwide, plus the Catalan questions below.
 *
 * TRIVIA_UK_ONLY lists the British questions by their exact wording in
 * data/trivia-hard.js ("hard"), data/trivia-medium.js ("medium") and
 * data/trivia-easy.js ("easy"). If you reword one of them there, reword it here too (tests/regions.js checks they match).
 * To add a Catalan question, add it to TRIVIA_CATALAN, in the usual format:
 * [question, correct answer, wrong, wrong, wrong]. Questions for everyone go at the
 * end of their category in the main files, as before.
 */
const TRIVIA_REGIONS = [
  { id: 'uk',    label: '🇬🇧 UK' },
  { id: 'world', label: '🌍 Worldwide' },
  { id: 'cat',   label: 'Catalunya' },
];

const TRIVIA_UK_ONLY = {
  easy: {
    geo: [
      'What is the capital of Scotland?',
      'What is the capital of Wales?',
      'Which river flows through London?',
      'What is the capital of Northern Ireland?',
      'Which sea lies between Great Britain and Ireland?',
      'What is the highest mountain in Britain?',
      "Which UK country has a red dragon on its flag?",
    ],
    tv: [
      'Which "Doctor Who" villains shout "Exterminate!"?',
      'What is the BBC show where celebrities learn to dance with professional partners?',
      "Which TV baking contest is held in a big white tent?",
    ],
    hist: [
      'In which year was the Battle of Hastings?',
      'Guy Fawkes tried to blow up which building in 1605?',
      'Who was the first woman to be Prime Minister of the UK?',
      'The Great Fire of London in 1666 started in what kind of shop on Pudding Lane?',
      'Which Anglo-Saxon king is said to have burnt the cakes?',
      'Which Tudor queen was nicknamed "Bloody Mary"?',
      'Which of Henry VIII\'s warships was raised from the Solent in 1982?',
      'Who was the famous admiral killed at the Battle of Trafalgar in 1805?',
      'Which queen reigned during most of the 1800s and gave her name to an era?',
      "What is the model of Guy Fawkes that's burnt on Bonfire Night called?",
      "Which flower is worn in Britain to remember soldiers who died in war?",
    ],
    sport: [
      'How many points is the black ball worth in snooker?',
      'What is the Grand National?',
      'What is the highest score you can get with three darts?',
      'In which board game would you buy Park Lane and Mayfair?',
      'In cricket, how many balls are there in an over?',
      'In the classic UK game of Cluedo, who is the murder victim?',
      'Which sport is played at Lord\'s in London?',
      'In snooker, what colour are the 15 balls in the triangle at the start?',
      'Which sport is played at Twickenham Stadium?',
    ],
  },
  medium: {
    geo: [
      "In which English county is Land's End?",
      "What is the longest river in the UK?",
      "What is the highest mountain in Wales?",
      "Windermere is in which national park?",
      "Which river flows through Newcastle?",
      "Which English city is known as \"the Steel City\"?",
      "Which Welsh city stands at the mouth of the River Taff?",
      "Which English city has a famous Shambles street and a Minster?",
      "In which city is the Clifton Suspension Bridge?",
    ],
    tv: [
      "What was Del Boy's surname in 'Only Fools and Horses'?",
      "What was the name of the Spanish waiter in 'Fawlty Towers'?",
      "What is the name of the pub in 'Coronation Street'?",
      "'The Queen Vic' is the pub in which soap?",
      "Who played the title role in 'The Vicar of Dibley'?",
      'Which children\'s programme featured Zippy, George and Bungle?',
      'In which sitcom did Victor Meldrew say "I don\'t believe it!"?',
      "What was the name of Basil Fawlty's wife?",
      'Who played Rodney in "Only Fools and Horses"?',
      'Who presented "Blind Date"?',
      "Who played Captain Mainwaring in 'Dad's Army'?",
      "Which seaside town was 'Fawlty Towers' set in?",
      "In 'Blackadder', what was Baldrick's favourite vegetable?",
      "Whose catchphrase was 'Nice to see you, to see you nice'?",
      "The Two Ronnies were Ronnie Barker and Ronnie who?",
      "Which 1960s puppet show featured International Rescue?",
      "Who played Hyacinth Bucket in 'Keeping Up Appearances'?",
      "Which TV detective famously drove a red Jaguar Mark 2?",
      "Which film has the line 'You're only supposed to blow the bloody doors off!'?",
      "Who played Doctor Who from 1974 to 1981, with a very long scarf?",
      "What was the name of the robot dog in \"Doctor Who\"?",
      "Which comedy double act signed off with \"Bring Me Sunshine\"?",
      "Who plays the boss David Brent in the British \"The Office\"?",
      "Which soap is set in the village once called Beckindale?",
    ],
    hist: [
      'Which plotter was caught guarding the gunpowder under Parliament in 1605?',
      'Which wars were fought between the houses of York and Lancaster?',
      "Which Roman emperor began a wall across northern Britain in AD 122?",
      "Who succeeded Margaret Thatcher as Prime Minister in 1990?",
      "Which king abdicated in 1936 to marry Wallis Simpson?",
      "The Falklands War was fought in which year?",
      "Which ship did Nelson command at Trafalgar?",
      "Which queen of the Iceni led a revolt against the Romans in AD 60?",
      "Which wife of Henry VIII was the mother of Elizabeth I?",
      "Who led the Parliament side to victory over Charles I and later became Lord Protector?",
      "Which architect rebuilt St Paul's Cathedral after the Great Fire?",
      "Which Scottish king won the Battle of Bannockburn in 1314?",
      "Which king was found buried under a car park in Leicester?",
    ],
    music: [
      "Who had the 1984 Christmas No.1 with 'Do They Know It's Christmas?'",
    ],
    sport: [
      'What is the most expensive property on a UK Monopoly board?',
      'In which year did England win the Rugby World Cup?',
      "Which cricket ground is in St John's Wood, London?",
      'Which famous horse race is run at Aintree?',
      'Which footballer was known as "Gazza"?',
      'In 2013, who became the first British man to win Wimbledon for 77 years?',
      "Who scored a hat-trick in the 1966 World Cup final?",
      "Which horse won the Grand National three times in the 1970s?",
      "At which racecourse is the Derby run?",
      "Which sport did Eddie 'the Eagle' Edwards compete in?",
      "Which annual race is rowed between Putney and Mortlake?",
    ],
    sci: [
      "What is Britain's largest native land carnivore?",
      "Who presented \"The Sky at Night\" for over 50 years?",
      "Which tree produces conkers?",
    ],
  },
  hard: {
    geo: [
      "Which Scottish city is known as \"The Granite City\"?",
      "Which English city did the Romans call Eboracum?",
      "The Giant's Causeway is in which county?",
      "Lewis and Harris are in which group of Scottish islands?",
      "Lerwick is the main town of which islands?",
    ],
    tv: [
      "Who was the first actor to play Doctor Who?",
      "What was Ronnie Barker's character called in 'Porridge'?",
      "Which 1981 British film about two runners at the 1924 Olympics won the Best Picture Oscar?",
      "Who was the first presenter of 'Countdown' in 1982?",
      "In which fictional town was 'Dad's Army' set?",
      "Who played Matron in several 'Carry On' films?",
      "What was the name of the 'Bullseye' mascot?",
      "In 'Steptoe and Son', what was the family business?",
      "The soap \"Brookside\" was set in which city?",
      "In which Welsh village was 'The Prisoner' filmed?",
      "Who played Emma Peel in 'The Avengers'?",
      "Which author created Inspector Morse?",
      "Whom did Nigel Hawthorne play in 'Yes, Minister'?",
      "Who was the first presenter of 'Mastermind'?",
      "Which 1971 Michael Caine film was set in Newcastle?",
    ],
    hist: [
      "Who was Prime Minister when the UK joined the EEC in 1973?",
      "In which year did Britain switch to decimal currency?",
      "In which year was Queen Elizabeth II crowned?",
      "Who was queen of England for just nine days in 1553?",
      "Who was the first Tudor king?",
      "Which wife of Henry VIII was the mother of Edward VI?",
      "In which year was the NHS founded?",
      "In which year did Queen Victoria die?",
      "In which ship did Francis Drake sail around the world?",
      "Which 1746 battle is called the last pitched battle on British soil?",
      "Who is the only British Prime Minister to have been assassinated?",
      "Which emperor ordered the Roman invasion of Britain in AD 43?",
      "Who led the Peasants' Revolt of 1381?",
    ],
    sci: [
      "What is Britain's largest bird of prey?",
      "Who designed the Clifton Suspension Bridge?",
    ],
    sport: [
      "Which snooker player won six world titles in the 1980s?",
      "Who won the Wimbledon ladies' title in the Queen's Silver Jubilee year, 1977?",
      "Which Briton won Olympic decathlon gold in 1980 and 1984?",
      "To which music did Torvill and Dean skate their perfect 1984 routine?",
      "The Calcutta Cup is played for in which sport?",
      "Which was the first English club to win the European Cup, in 1968?",
      "Which British boxer was known as \"Our 'Enry\"?",
      "Which jockey rode a record nine Derby winners?",
      "Who beat Steve Davis on the final black in the 1985 world snooker final?",
      "Which club did Brian Clough lead to two European Cups?",
      "Which racecourse holds the St Leger?",
      "How far apart are the wickets on a cricket pitch?",
    ],
  },
};

/* Catalan questions: only asked when the TV is set to Catalunya. */
const TRIVIA_CATALAN = {
  easy: {
    geo: [
      ["What is the capital of Catalonia?", "Barcelona", "Girona", "Tarragona", "Lleida"],
      ["Which hill in Barcelona has a funfair on top?", "Tibidabo", "Montjuïc", "Montserrat", "Collserola"],
      ["Which sea is Barcelona on?", "The Mediterranean", "The Atlantic", "The Cantabrian Sea", "The Adriatic"],
      ["Which famous Barcelona street runs from Plaça de Catalunya down to the sea?", "La Rambla", "Passeig de Gràcia", "The Diagonal", "Gran Via"],
      ["Which river forms a big delta in the south of Catalonia?", "The Ebro", "The Llobregat", "The Ter", "The Segre"],
      ["Which Barcelona hill has a castle and the Magic Fountain?", "Montjuïc", "Tibidabo", "Montserrat", "Collserola"],
      ["What is the nickname of Gaudí's Casa Milà?", "La Pedrera", "La Rodona", "El Castell", "La Torre"],
      ["Which Gaudí house on Passeig de Gràcia has a roof like a dragon's back?", "Casa Batlló", "Casa Vicens", "Palau Güell", "Casa Calvet"],
    ],
    hist: [
      ["Which architect designed the Sagrada Família?", "Antoni Gaudí", "Pablo Picasso", "Salvador Dalí", "Joan Miró"],
      ["Which Barcelona park has Gaudí's famous mosaic dragon, 'el drac'?", "Park Güell", "The Parc de la Ciutadella", "Montjuïc", "Tibidabo"],
      ["Which painter from Figueres is famous for his melting clocks?", "Salvador Dalí", "Joan Miró", "Pablo Picasso", "Antoni Gaudí"],
      ["What is the Catalan flag called?", "La Senyera", "La Rojigualda", "El Penó", "La Creu"],
      ["How many red stripes are on the Catalan flag?", "Four", "Three", "Five", "Nine"],
      ["Which Barcelona-born painter has a museum, the Fundació, in the city?", "Joan Miró", "Pablo Picasso", "Salvador Dalí", "Joaquín Sorolla"],
    ],
    sport: [
      ["What is the name of FC Barcelona's stadium?", "The Camp Nou", "The Bernabéu", "Mestalla", "The Metropolitano"],
      ["What are the human towers at Catalan festivals called?", "Castells", "Gegants", "Correfocs", "Capgrossos"],
      ["On Sant Jordi, 23 April, what do people in Catalonia give each other?", "A book and a rose", "Chocolate eggs", "A candle", "A bag of sweets"],
      ["At Christmas, what do Catalan children hit with sticks so that it 'poos' presents?", "The Tió", "A piñata", "The Christmas tree", "A drum"],
      ["What colours are FC Barcelona's shirts?", "Blue and red", "Red and white", "All white", "Blue and white"],
      ["Which figure is hidden in Catalan nativity scenes doing a poo?", "The caganer", "The pastoret", "The gegant", "The capgròs"],
      ["On the night of 23 June, what festival is celebrated with bonfires and fireworks?", "Sant Joan", "Sant Jordi", "Carnaval", "La Castanyada"],
      ["What is Barcelona's big festival in September called?", "La Mercè", "The Festa Major de Gràcia", "Sant Jordi", "Carnaval"],
      ["What is bread rubbed with tomato and olive oil called in Catalan?", "Pa amb tomàquet", "Coca", "Escalivada", "Fuet"],
      ["Which dessert is a Catalan version of crème brûlée?", "Crema catalana", "Mel i mató", "Flam", "Arròs amb llet"],
    ],
    music: [
      ["Which Catalan singer had hits with 'Malamente' and 'Despechá'?", "Rosalía", "Shakira", "Aitana", "Bad Bunny"],
    ],
  },
  medium: {
    geo: [
      ["Which mountain near Barcelona is home to a Benedictine monastery and La Moreneta?", "Montserrat", "Montseny", "Tibidabo", "Collserola"],
      ["Which stretch of coast runs from Blanes to the French border?", "The Costa Brava", "The Costa Daurada", "The Maresme", "The Garraf"],
      ["Which small country in the Pyrenees has Catalan as its official language?", "Andorra", "Monaco", "San Marino", "Liechtenstein"],
      ["What was Tarragona called in Roman times?", "Tarraco", "Barcino", "Gerunda", "Ilerda"],
    ],
    tv: [
      ["On which channel is the evening news 'Telenotícies'?", "TV3", "La 2", "8tv", "Antena 3"],
      ["Which TV3 programme makes fun of politicians with impressionists?", "Polònia", "La Riera", "Els Matins", "Com si fos ahir"],
      ["Which 2008 Woody Allen film starred Javier Bardem, Penélope Cruz and Scarlett Johansson?", "Vicky Cristina Barcelona", "Midnight in Paris", "To Rome with Love", "Match Point"],
    ],
    hist: [
      ["On which date is the Diada, the National Day of Catalonia?", "11 September", "23 April", "24 June", "12 October"],
      ["What is the Catalan national anthem called?", "Els Segadors", "L'Estaca", "El Cant dels Ocells", "Muntanyes del Canigó"],
      ["What was the name of the mascot of the 1992 Olympics?", "Cobi", "Naranjito", "Curro", "Misha"],
    ],
    sci: [
      ["Which pink wading bird lives in large flocks in the Ebro Delta?", "The flamingo", "The spoonbill", "The stork", "The heron"],
    ],
    sport: [
      ["What is the traditional Catalan circle dance called?", "The sardana", "The jota", "The fandango", "The muñeira"],
      ["In castells, what is the child who climbs to the very top called?", "L'enxaneta", "L'acotxador", "La pinya", "El folre"],
      ["Which motorcycle racer from Cervera is a multiple MotoGP world champion?", "Marc Márquez", "Jorge Lorenzo", "Dani Pedrosa", "Àlex Crivillé"],
      ["Which coach from Santpedor led FC Barcelona to the treble in 2009?", "Pep Guardiola", "Luis Enrique", "Frank Rijkaard", "Xavi Hernández"],
      ["What is FC Barcelona's motto?", "Més que un club", "Força Barça", "Sempre endavant", "Un club, una ciutat"],
      ["What sauce do you dip calçots in?", "Romesco (or salvitxada)", "Allioli", "Mojo picón", "Salsa brava"],
      ["What sweets made of marzipan and pine nuts are eaten on All Saints' Day?", "Panellets", "Turrons", "Bunyols", "Carquinyolis"],
      ["In a correfoc, who runs through the crowd with fireworks?", "Devils (diables)", "Giants (gegants)", "Big-heads (capgrossos)", "Shepherds (pastors)"],
    ],
    music: [
      ["Which Barcelona soprano sang 'Barcelona' with Freddie Mercury?", "Montserrat Caballé", "Victoria de los Ángeles", "Teresa Berganza", "Ainhoa Arteta"],
      ["Which Barcelona tenor was one of the Three Tenors?", "Josep Carreras", "Jaume Aragall", "Alfredo Kraus", "Andrea Bocelli"],
    ],
  },
  hard: {
    geo: [
      ["What is the highest mountain in Catalonia?", "Pica d'Estats", "Puigmal", "Pedraforca", "Montseny"],
      ["In which Catalan province is the Ebro Delta?", "Tarragona", "Lleida", "Girona", "Barcelona"],
      ["What is the capital of the Val d'Aran?", "Vielha", "Puigcerdà", "La Seu d'Urgell", "Sort"],
      ["Which Girona river is lined with colourful houses hanging over the water?", "The Onyar", "The Segre", "The Llobregat", "The Besòs"],
      ["Which town near Barcelona is the capital of cava?", "Sant Sadurní d'Anoia", "Igualada", "Sitges", "Reus"],
    ],
    tv: [
      ["Which Catalan-language film won the Goya for Best Film in 2011?", "Pa negre", "Alcarràs", "Estiu 1993", "Incerta glòria"],
      ["Which 2022 Catalan-language film by Carla Simón is about a family of peach farmers?", "Alcarràs", "Estiu 1993", "Pa negre", "Els dies que vindran"],
      ["Which Carlos Ruiz Zafón novel begins in the Cemetery of Forgotten Books?", "The Shadow of the Wind", "Cathedral of the Sea", "The Time in Between", "Captain Alatriste"],
    ],
    hist: [
      ["In which year did Barcelona fall in the War of the Spanish Succession, remembered on the Diada?", "1714", "1640", "1808", "1492"],
      ["Which architect designed the Palau de la Música Catalana?", "Lluís Domènech i Montaner", "Antoni Gaudí", "Josep Puig i Cadafalch", "Ildefons Cerdà"],
      ["Who planned Barcelona's Eixample, with its grid of streets and cut corners?", "Ildefons Cerdà", "Antoni Gaudí", "Lluís Domènech i Montaner", "Josep Puig i Cadafalch"],
      ["Which Catalan cellist told the United Nations in 1971, 'I am a Catalan'?", "Pau Casals", "Enric Granados", "Isaac Albéniz", "Frederic Mompou"],
      ["In which year did Barcelona hold its first Universal Exhibition, in the Parc de la Ciutadella?", "1888", "1929", "1992", "1900"],
      ["Which designer created the 1992 Olympic mascot, a sheepdog drawn in a Cubist style?", "Javier Mariscal", "Joan Miró", "Ferran Adrià", "Antoni Tàpies"],
    ],
    sci: [
      ["Which inventor from Figueres built the 'Ictíneo', one of the first submarines?", "Narcís Monturiol", "Isaac Peral", "Ildefons Cerdà", "Ramon Llull"],
    ],
    sport: [
      ["In which year did FC Barcelona first win the European Cup, at Wembley?", "1992", "1986", "1997", "2006"],
      ["Which club plays at the RCDE Stadium in Cornellà-El Prat?", "RCD Espanyol", "FC Barcelona", "CE Europa", "CE Sabadell"],
      ["Which town is famous for calçots and the calçotada?", "Valls", "Reus", "Lleida", "Vic"],
      ["Which city hosted the start of the 2026 Tour de France?", "Barcelona", "Bilbao", "Florence", "Lille"],
    ],
    music: [
      ["Which Catalan singer-songwriter wrote and sang 'Mediterráneo' (1971)?", "Joan Manuel Serrat", "Lluís Llach", "Raimon", "Sisa"],
      ["Which Lluís Llach song became an anthem against the Franco regime?", "L'estaca", "Al vent", "Paraules d'amor", "Mediterráneo"],
    ],
  },
};

/* The TV's setting (kept in this laptop's browser). UK unless changed. */
function triviaRegion() {
  const r = store.get('bdg-region', 'uk');
  return TRIVIA_REGIONS.some(x => x.id === r) ? r : 'uk';
}

/* One bank of questions for the TV's region: 'hard', 'medium' or 'easy' (anything else
   means 'medium'). Each bank (and region) keeps its own list of which questions have
   been asked, by their place in the list. */
const TRIVIA_LEVELS = { hard: () => TRIVIA_HARD, medium: () => TRIVIA_MEDIUM, easy: () => TRIVIA_EASY };
const triviaBankCache = {};
function triviaBank(catId, want) {
  const level = TRIVIA_LEVELS[want] ? want : 'medium';
  return { all: triviaRegionBank(catId, level), key: triviaUsedKey(catId, level), level };
}
/* Draw a question that hasn't been asked recently (remembered between games).
   'easy' and 'hard' draw only those. 'medium' mixes medium and easy ones, half and
   half: gentler, and longer before any repeat. Once one bank has been used up it carries
   on with the other, and only when both have do the ones asked longest ago come round
   again (Asked in js/common.js).
   ok(row): can this game ask it? */
function triviaDraw(catId, want, ok = () => true) {
  const level = triviaBank(catId, want).level;
  const banks = (level === 'medium' ? ['medium', 'easy'] : [level]).map(l => {
    const { all, key } = triviaBank(catId, l);
    return { all, key, from: l, can: all.map((_, i) => i).filter(i => ok(all[i])), used: store.get(key, []) };
  }).filter(b => b.can.length);
  const fresh = banks.filter(b => b.can.some(i => !b.used.includes(i)));
  const b = pickRandom(fresh.length ? fresh : banks);
  const i = pickRandom(Asked.next(b.can, b.used));
  Asked.add(b.key, i);
  return { row: b.all[i], level, from: b.from };   // from: the bank it came out of (medium has easy ones mixed in)
}
function triviaUsedKey(catId, level) {
  const prefix = `bdg-used-${level}-`;
  const region = triviaRegion();
  return region === 'uk' ? prefix + catId : `${prefix}${region}-${catId}`;
}
function triviaRegionBank(catId, level) {
  const base = TRIVIA_LEVELS[level]()[catId] || [];
  const region = triviaRegion();
  if (region === 'uk') return base;
  const cacheKey = `${region}|${level}|${catId}`;
  if (!triviaBankCache[cacheKey]) {
    const british = new Set(TRIVIA_UK_ONLY[level][catId] || []);
    const all = base.filter(row => !british.has(row[0]));
    if (region === 'cat') all.push(...(TRIVIA_CATALAN[level][catId] || []));
    triviaBankCache[cacheKey] = all;
  }
  return triviaBankCache[cacheKey];
}
