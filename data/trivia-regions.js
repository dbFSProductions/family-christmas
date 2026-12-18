/*
 * Where the family is: which questions suit them (⚙️ Settings on the TV, "Questions for").
 *
 *   🇬🇧 UK         every question, exactly as before.
 *   🌍 Worldwide  leaves out the very British ones (listed below), for families
 *                 anywhere else.
 *   Catalunya     the same as Worldwide, plus the Catalan questions below.
 *
 * TRIVIA_UK_ONLY lists the British questions by their exact wording in
 * data/trivia-questions.js ("main"), data/trivia-medium.js ("medium") and
 * data/trivia-easy.js ("easy"). If you reword
 * one of them there, reword it here too (tests/regions.js checks they match).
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
  main: {
    geo: [
      'What is the longest river in the UK?',
      'What is the highest mountain in Wales?',
      'Which Scottish city is known as "The Granite City"?',
      'Windermere is in which national park?',
      'Which river flows through Newcastle?',
      'Which is the largest of the Channel Islands?',
      'Ben Nevis looms over which Scottish town?',
      'What is the most northerly point of mainland Britain?',
      'Which English city did the Romans call Eboracum?',
      'The Giant\'s Causeway is in which county?',
      'Which Scottish loch holds the most water?',
      'Lewis and Harris are in which group of Scottish islands?',
      'Which English city is known as "the Steel City"?',
      'In which sea is the Dogger Bank?',
      'Lerwick is the main town of which islands?',
      'Which Welsh city stands at the mouth of the River Taff?',
    ],
    tv: [
      'Who played Captain Mainwaring in \'Dad\'s Army\'?',
      'Which seaside town was \'Fawlty Towers\' set in?',
      'Who was the first actor to play Doctor Who?',
      'What was Ronnie Barker\'s character called in \'Porridge\'?',
      'Which 1981 British film about two runners at the 1924 Olympics won the Best Picture Oscar?',
      'Who was the first presenter of \'Countdown\' in 1982?',
      'In \'Blackadder\', what was Baldrick\'s favourite vegetable?',
      'Whose catchphrase was \'Nice to see you, to see you nice\'?',
      'The Two Ronnies were Ronnie Barker and Ronnie who?',
      'In which fictional town was \'Dad\'s Army\' set?',
      'Which 1960s puppet show featured International Rescue?',
      'Who played Hyacinth Bucket in \'Keeping Up Appearances\'?',
      'Which TV detective famously drove a red Jaguar Mark 2?',
      'Who played Matron in several \'Carry On\' films?',
      'What were the Goods\' first names in \'The Good Life\'?',
      'Which \'Last of the Summer Wine\' character wore wrinkled stockings?',
      'Which film has the line \'You\'re only supposed to blow the bloody doors off!\'?',
      'What was the name of the \'Bullseye\' mascot?',
      'Who presented \'Bullseye\'?',
      'Who ran the corner shop in \'Open All Hours\'?',
      'In \'Steptoe and Son\', what was the family business?',
      'What did Captain Mainwaring often call Private Pike?',
      'Who played Doctor Who from 1974 to 1981, with a very long scarf?',
      'The soap "Brookside" was set in which city?',
      'What was the name of the robot dog in "Doctor Who"?',
      'Which comedy double act signed off with "Bring Me Sunshine"?',
      'Who played Frank Spencer in "Some Mothers Do \'Ave \'Em"?',
      'Who directed \'Brief Encounter\' (1945)?',
      'In which Ealing comedy does a gang pose as a string quintet?',
      'How many members of the D\'Ascoyne family did Alec Guinness play in \'Kind Hearts and Coronets\'?',
      'In which Welsh village was \'The Prisoner\' filmed?',
      'Who played Emma Peel in \'The Avengers\'?',
      'What was the rebels\' first ship called in \'Blake\'s 7\'?',
      'Which author created Inspector Morse?',
      'Who wrote \'Abigail\'s Party\'?',
      'Which Dennis Potter serial starred Michael Gambon as a writer with psoriasis?',
      'In which city was \'Boys from the Blackstuff\' set?',
      'Who won the Best Actress Oscar for \'Women in Love\'?',
      'Whom did Nigel Hawthorne play in \'Yes, Minister\'?',
      'In \'Porridge\', in which prison was Fletcher serving his time?',
      'Which \'Doctor Who\' companion did Elisabeth Sladen play?',
      'Who played Rigsby in \'Rising Damp\'?',
      'Who was the first presenter of \'Mastermind\'?',
      'Which 1971 Michael Caine film was set in Newcastle?',
    ],
    hist: [
      'Who was Prime Minister when the UK joined the EEC in 1973?',
      'In which year did Britain switch to decimal currency?',
      'Which Roman emperor began a wall across northern Britain in AD 122?',
      'In which year was Queen Elizabeth II crowned?',
      'Which Prime Minister said Britons had "never had it so good"?',
      'Who succeeded Margaret Thatcher as Prime Minister in 1990?',
      'When did the big miners\' strike led by Arthur Scargill take place?',
      'Who was queen of England for just nine days in 1553?',
      'Which king abdicated in 1936 to marry Wallis Simpson?',
      'Who was the first woman to sit in the House of Commons, in 1919?',
      'Which Labour Prime Minister talked of \'the white heat\' of technology?',
      'The Falklands War was fought in which year?',
      'Which ship did Nelson command at Trafalgar?',
      'Who was the first Tudor king?',
      'Which wife of Henry VIII was the mother of Edward VI?',
      'In which year was the NHS founded?',
      'Which queen of the Iceni led a revolt against the Romans in AD 60?',
      'In which year did Queen Victoria die?',
      'In which ship did Francis Drake sail around the world?',
      'Which king of Wessex defeated the Danes at Edington in 878?',
      'Which 1746 battle is called the last pitched battle on British soil?',
      'Who is the only British Prime Minister to have been assassinated?',
      'In which year did the Act of Union join England and Scotland?',
      'Which emperor ordered the Roman invasion of Britain in AD 43?',
      'Who was the first Labour Prime Minister?',
      'Who was Prime Minister during the Suez Crisis of 1956?',
      'Which Act of 1832 abolished the "rotten boroughs"?',
      'Who led the Peasants\' Revolt of 1381?',
      'Who was Prime Minister when Britain entered the Crimean War?',
      'Which king was murdered at Berkeley Castle in 1327?',
      'From which county did the Tolpuddle Martyrs come?',
      'In which county was the Battle of Bosworth Field fought in 1485?',
      'Which king gave the Royal Society its charter in 1662?',
      'Who succeeded Oliver Cromwell as Lord Protector?',
      'In which year did some British women first win the vote in general elections?',
    ],
    sci: [
      'What is Britain\'s largest native land carnivore?',
      'What is Britain\'s largest bird of prey?',
      'What kind of animal is a natterjack?',
      'Who designed the Clifton Suspension Bridge?',
      'Who presented "The Sky at Night" for over 50 years?',
      'What kind of animal is a slow worm?',
      'Which British bird can climb down a tree trunk head first?',
    ],
    sport: [
      'Who scored a hat-trick in the 1966 World Cup final?',
      'Which snooker player won six world titles in the 1980s?',
      'Which horse won the Grand National three times in the 1970s?',
      'Who won the Wimbledon ladies\' title in the Queen\'s Silver Jubilee year, 1977?',
      'Which Briton won Olympic decathlon gold in 1980 and 1984?',
      'To which music did Torvill and Dean skate their perfect 1984 routine?',
      'The Calcutta Cup is played for in which sport?',
      'Which was the first English club to win the European Cup, in 1968?',
      'At which racecourse is the Derby run?',
      'Which sport did Eddie \'the Eagle\' Edwards compete in?',
      'Which annual race is rowed between Putney and Mortlake?',
      'Which Welsh fly-half was nicknamed "The King"?',
      'Which British boxer was known as "Our \'Enry"?',
      'Which jockey rode a record nine Derby winners?',
      'Which county did Ian Botham play for in the 1981 Ashes summer?',
      'Who took back the England captaincy from Botham during the 1981 Ashes?',
      'In 1969, who became the first Briton for 18 years to win the Open?',
      'Who beat Steve Davis on the final black in the 1985 world snooker final?',
      'Which club did Brian Clough lead to two European Cups?',
      'Which racecourse holds the St Leger?',
      'Who was the first cricketer to score 100 first-class hundreds?',
      'Who was the first footballer knighted while still playing?',
      'Which Briton won the 800 metres at the 1980 Moscow Olympics?',
      'How far apart are the wickets on a cricket pitch?',
      'Which horse won the Cheltenham Gold Cup three years running, 1964–66?',
      'In darts, what is a score of 26 (a 20, a 5 and a 1) called?',
      'Which English bowler took 19 wickets in one Test against Australia in 1956?',
    ],
  },
  easy: {
    geo: [
      'What is the capital of Scotland?',
      'What is the capital of Wales?',
      'Which river flows through London?',
      'What is the capital of Northern Ireland?',
      'Which sea lies between Great Britain and Ireland?',
      'What is the highest mountain in Britain?',
    ],
    tv: [
      'Which "Doctor Who" villains shout "Exterminate!"?',
      'What is the BBC show where celebrities learn to dance with professional partners?',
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
    ],
    hist: [
      'Which plotter was caught guarding the gunpowder under Parliament in 1605?',
      'Which wars were fought between the houses of York and Lancaster?',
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
    ],
  },
};

/* Catalan questions: only asked when the TV is set to Catalunya. */
const TRIVIA_CATALAN = {
  main: {
    geo: [
      ["What is the highest mountain in Catalonia?", "Pica d'Estats", "Puigmal", "Pedraforca", "Montseny"],
      ["In which Catalan province is the Ebro Delta?", "Tarragona", "Lleida", "Girona", "Barcelona"],
      ["Which mountain near Barcelona is home to a Benedictine monastery and La Moreneta?", "Montserrat", "Montseny", "Tibidabo", "Collserola"],
      ["What is the capital of the Val d'Aran?", "Vielha", "Puigcerdà", "La Seu d'Urgell", "Sort"],
      ["Which stretch of coast runs from Blanes to the French border?", "The Costa Brava", "The Costa Daurada", "The Maresme", "The Garraf"],
      ["In which city is the Concurs de Castells held every two years, in the old bullring?", "Tarragona", "Valls", "Vilafranca del Penedès", "Reus"],
      ["Which small country in the Pyrenees has Catalan as its official language?", "Andorra", "Monaco", "San Marino", "Liechtenstein"],
      ["Which Girona river is lined with colourful houses hanging over the water?", "The Onyar", "The Segre", "The Llobregat", "The Besòs"],
      ["What is Catalonia's only national park?", "Aigüestortes i Estany de Sant Maurici", "Montseny", "Cap de Creus", "The Ebro Delta"],
      ["What was Tarragona called in Roman times?", "Tarraco", "Barcino", "Gerunda", "Ilerda"],
      ["Which town near Barcelona is the capital of cava?", "Sant Sadurní d'Anoia", "Igualada", "Sitges", "Reus"],
    ],
    tv: [
      ["On which channel is the evening news 'Telenotícies'?", "TV3", "La 2", "8tv", "Antena 3"],
      ["Which Catalan-language film won the Goya for Best Film in 2011?", "Pa negre", "Alcarràs", "Estiu 1993", "Incerta glòria"],
      ["Which 2022 Catalan-language film by Carla Simón is about a family of peach farmers?", "Alcarràs", "Estiu 1993", "Pa negre", "Els dies que vindran"],
      ["Which comedian from Reus hosted the late-night show 'Late Motiv'?", "Andreu Buenafuente", "Berto Romero", "David Broncano", "Pablo Motos"],
      ["Which TV3 programme makes fun of politicians with impressionists?", "Polònia", "La Riera", "Els Matins", "Com si fos ahir"],
      ["Which 2008 Woody Allen film starred Javier Bardem, Penélope Cruz and Scarlett Johansson?", "Vicky Cristina Barcelona", "Midnight in Paris", "To Rome with Love", "Match Point"],
      ["Which Carlos Ruiz Zafón novel begins in the Cemetery of Forgotten Books?", "The Shadow of the Wind", "Cathedral of the Sea", "The Time in Between", "Captain Alatriste"],
      ["Which Mercè Rodoreda novel is set in Gràcia during the Civil War?", "La plaça del Diamant", "Solitud", "Incerta glòria", "Pa negre"],
    ],
    hist: [
      ["On which date is the Diada, the National Day of Catalonia?", "11 September", "23 April", "24 June", "12 October"],
      ["In which year did Barcelona fall in the War of the Spanish Succession, remembered on the Diada?", "1714", "1640", "1808", "1492"],
      ["Which architect designed the Palau de la Música Catalana?", "Lluís Domènech i Montaner", "Antoni Gaudí", "Josep Puig i Cadafalch", "Ildefons Cerdà"],
      ["Who planned Barcelona's Eixample, with its grid of streets and cut corners?", "Ildefons Cerdà", "Antoni Gaudí", "Lluís Domènech i Montaner", "Josep Puig i Cadafalch"],
      ["Which Catalan cellist told the United Nations in 1971, 'I am a Catalan'?", "Pau Casals", "Enric Granados", "Isaac Albéniz", "Frederic Mompou"],
      ["In which year did Barcelona hold its first Universal Exhibition, in the Parc de la Ciutadella?", "1888", "1929", "1992", "1900"],
      ["Which Catalan president returned from exile in 1977 and said 'Ja sóc aquí'?", "Josep Tarradellas", "Jordi Pujol", "Lluís Companys", "Pasqual Maragall"],
      ["What is the Catalan national anthem called?", "Els Segadors", "L'Estaca", "El Cant dels Ocells", "Muntanyes del Canigó"],
      ["What was the name of the mascot of the 1992 Olympics?", "Cobi", "Naranjito", "Curro", "Misha"],
      ["Which designer created the 1992 Olympic mascot, a sheepdog drawn in a Cubist style?", "Javier Mariscal", "Joan Miró", "Ferran Adrià", "Antoni Tàpies"],
    ],
    sci: [
      ["Which inventor from Figueres built the 'Ictíneo', one of the first submarines?", "Narcís Monturiol", "Isaac Peral", "Ildefons Cerdà", "Ramon Llull"],
      ["Which pink wading bird lives in large flocks in the Ebro Delta?", "The flamingo", "The spoonbill", "The stork", "The heron"],
    ],
    sport: [
      ["In which year did FC Barcelona first win the European Cup, at Wembley?", "1992", "1986", "1997", "2006"],
      ["Which club plays at the RCDE Stadium in Cornellà-El Prat?", "RCD Espanyol", "FC Barcelona", "CE Europa", "CE Sabadell"],
      ["What is the traditional Catalan circle dance called?", "The sardana", "The jota", "The fandango", "The muñeira"],
      ["In castells, what is the child who climbs to the very top called?", "L'enxaneta", "L'acotxador", "La pinya", "El folre"],
      ["Which motorcycle racer from Cervera is a multiple MotoGP world champion?", "Marc Márquez", "Jorge Lorenzo", "Dani Pedrosa", "Àlex Crivillé"],
      ["Which coach from Santpedor led FC Barcelona to the treble in 2009?", "Pep Guardiola", "Luis Enrique", "Frank Rijkaard", "Xavi Hernández"],
      ["What is FC Barcelona's motto?", "Més que un club", "Força Barça", "Sempre endavant", "Un club, una ciutat"],
      ["Which town is famous for calçots and the calçotada?", "Valls", "Reus", "Lleida", "Vic"],
      ["What sauce do you dip calçots in?", "Romesco (or salvitxada)", "Allioli", "Mojo picón", "Salsa brava"],
      ["What sweets made of marzipan and pine nuts are eaten on All Saints' Day?", "Panellets", "Turrons", "Bunyols", "Carquinyolis"],
      ["In a correfoc, who runs through the crowd with fireworks?", "Devils (diables)", "Giants (gegants)", "Big-heads (capgrossos)", "Shepherds (pastors)"],
      ["Which city hosted the start of the 2026 Tour de France?", "Barcelona", "Bilbao", "Florence", "Lille"],
    ],
    music: [
      ["Which Catalan singer-songwriter wrote and sang 'Mediterráneo' (1971)?", "Joan Manuel Serrat", "Lluís Llach", "Raimon", "Sisa"],
      ["Which Lluís Llach song became an anthem against the Franco regime?", "L'estaca", "Al vent", "Paraules d'amor", "Mediterráneo"],
      ["Which Barcelona soprano sang 'Barcelona' with Freddie Mercury?", "Montserrat Caballé", "Victoria de los Ángeles", "Teresa Berganza", "Ainhoa Arteta"],
      ["Which Barcelona tenor was one of the Three Tenors?", "Josep Carreras", "Jaume Aragall", "Alfredo Kraus", "Andrea Bocelli"],
    ],
  },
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
  medium: {},
};

/* The TV's setting (kept in this laptop's browser). UK unless changed. */
function triviaRegion() {
  const r = store.get('bdg-region', 'uk');
  return TRIVIA_REGIONS.some(x => x.id === r) ? r : 'uk';
}

/* The question bank for whoever answers, for the TV's region: 'main', 'medium' or
   'easy' (true means 'easy', false 'main'). A level with no questions in that category
   uses the next one down, then the main one. Each bank (and region) keeps its own list
   of which questions have been asked, by their place in the list, so UK games
   remember exactly what they did before. */
const TRIVIA_LEVELS = { main: () => TRIVIA_QUESTIONS, medium: () => TRIVIA_MEDIUM, easy: () => TRIVIA_EASY };
const triviaBankCache = {};
function triviaBank(catId, want) {
  want = want === true ? 'easy' : want === false || !want ? 'main' : want;
  const tries = want === 'medium' ? ['medium', 'easy'] : [want];
  const level = tries.find(l => TRIVIA_LEVELS[l]?.()[catId]?.length && triviaRegionBank(catId, l).length) || 'main';
  return { all: triviaRegionBank(catId, level), key: triviaUsedKey(catId, level), easy: level === 'easy', level };
}
function triviaUsedKey(catId, level) {
  const prefix = level === 'main' ? 'bdg-used-' : `bdg-used-${level}-`;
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
