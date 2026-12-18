/*
 * Bluff — real obscure words.
 * w: the word, real: the true meaning, fakes: three ready-made bluffs
 * (players who'd rather not type can pick one of these with one tap). Keep them short
 * (30 letters at most), like a bluff someone would type, and never true: a fake that is
 * really another meaning of the word would be a right answer. tests/local.js checks.
 */
const BLUFF_WORDS = [
  { w: 'snollygoster', real: 'A shrewd, unprincipled person — especially a politician', fakes: ['A ghost in a Welsh tin mine', 'A coachman\'s woolly scarf', 'A late spring snowstorm'] },
  { w: 'gardyloo', real: 'A warning shout in old Edinburgh before slops were thrown out of an upstairs window', fakes: ['A Scottish harvest dance', 'A garden shed with a loo', 'A trowel for planting bulbs'] },
  { w: 'quockerwodger', real: 'A wooden puppet on strings — or a politician who does what someone else tells them', fakes: ['A Norfolk fisherman\'s smock', 'A pie of eel and potatoes', 'A farmyard guard goose'] },
  { w: 'widdershins', real: 'Anticlockwise — thought to be unlucky', fakes: ['Victorian cycling leg-warmers', 'The side fins of a flatfish', 'Shin bruises from the dark'] },
  { w: 'bumfuzzle', real: 'To confuse or fluster someone', fakes: ['Fluff in trouser turn-ups', 'A cheap fizzy wine', 'A clumsy fall on the ice'] },
  { w: 'crapulence', real: 'Feeling ill from eating or drinking too much', fakes: ['Extreme meanness with money', 'Making fake jewels look real', 'A badly written will'] },
  { w: 'absquatulate', real: 'To leave suddenly; to run off', fakes: ['To sit cross-legged', 'To squash something flat', 'To scoop out a marrow'] },
  { w: 'kakistocracy', real: 'Government by the least qualified or worst people', fakes: ['Rule by the army', 'Counting wealth in cattle', 'A fear of khaki uniforms'] },
  { w: 'sialoquent', real: 'Spraying saliva while you talk', fakes: ['Fluent in many languages', 'Speaking in a sleepy drawl', 'Having a sweet singing voice'] },
  { w: 'borborygmus', real: 'A rumbling, gurgling noise from the stomach', fakes: ['A Greek fish stew', 'A beetle found in compost', 'An ancient Greek lute'] },
  { w: 'groak', real: 'To watch people silently while they eat, hoping they\'ll offer you some', fakes: ['To croak like a frog', 'A rough Highland porridge', 'To grumble under your breath'] },
  { w: 'ultracrepidarian', real: 'Someone who gives opinions on things they know nothing about', fakes: ['Someone scared of the dark', 'A collector of old furniture', 'A monk who never wears shoes'] },
  { w: 'mumpsimus', real: 'Someone who sticks to a mistake or old habit even after being shown it\'s wrong', fakes: ['A mild form of mumps', 'A sulky, sleepy child', 'A Roman halfpenny coin'] },
  { w: 'pandiculation', real: 'Stretching and yawning, especially on waking up', fakes: ['Making bread rise', 'Cramming people into a room', 'Cutting cloth on the slant'] },
  { w: 'snickersnee', real: 'A large knife — or a fight with knives', fakes: ['A suppressed giggle in church', 'A sneeze you try to hold in', 'A sledge pulled by dogs'] },
  { w: 'tittynope', real: 'A small amount of something left over', fakes: ['A small bird of the tit family', 'A refusal said with a smile', 'A child\'s spinning top'] },
  { w: 'jentacular', real: 'To do with breakfast', fakes: ['Walking with a jaunty step', 'To do with the jaw', 'Shaped like a crescent moon'] },
  { w: 'apricate', real: 'To bask in the sun', fakes: ['To dry fruit in an oven', 'To guess the price of a thing', 'To apologise far too much'] },
  { w: 'cockalorum', real: 'A small but self-important man', fakes: ['A cockerel\'s crow at dawn', 'A chicken pasty', 'A rooster weathervane'] },
  { w: 'hobbledehoy', real: 'A clumsy, awkward youth', fakes: ['A horse that has gone lame', 'A sailor\'s shout to haul ropes', 'A cider-drinking song'] },
  { w: 'nudiustertian', real: 'To do with the day before yesterday', fakes: ['To do with bathing in the nude', 'Third in line to the throne', 'A Roman soldier without armour'] },
  { w: 'ergophobia', real: 'A fear of work', fakes: ['A fear of noisy machinery', 'A fear of exercise bikes', 'A fear of being stared at'] },
  { w: 'zarf', real: 'An ornamental metal holder for a coffee cup without a handle', fakes: ['A Turkish curly-toed slipper', 'The noise a camel makes', 'A small tent for one person'] },
  { w: 'griffonage', real: 'Careless, illegible handwriting', fakes: ['A cathedral\'s stone gargoyles', 'A young eagle\'s fluffy down', 'A heavy French tapestry'] },
  { w: 'curglaff', real: 'The shock you feel on first plunging into cold water', fakes: ['A Scottish griddle pancake', 'A sudden snort of laughter', 'A dog\'s low warning growl'] },
  { w: 'uhtceare', real: 'Lying awake before dawn, worrying', fakes: ['An Anglo-Saxon tax on cattle', 'A heavy wooden plough', 'A milkmaid\'s morning song'] },
  { w: 'gongoozler', real: 'Someone who idly watches the boats go by on a canal', fakes: ['A Victorian dinner gong', 'Someone who gobbles their food', 'The large bell on a lightship'] },
  { w: 'quidnunc', real: 'A nosy person who loves gossip', fakes: ['A clipped pound coin', 'A monk sworn to silence', 'A leather tobacco pouch'] },
  { w: 'valetudinarian', real: 'A person who worries far too much about their health', fakes: ['A long farewell speech', 'A gentleman\'s personal servant', 'Born on Valentine\'s Day'] },
  { w: 'lethologica', real: 'Not being able to remember the word you want', fakes: ['The study of rivers', 'A deep, dreamless sleep', 'A fear of losing your keys'] },
  { w: 'gobemouche', real: 'A gullible person who believes everything they hear', fakes: ['A French honey sweet', 'A French lace collar', 'A loud-mouthed fishwife'] },
  { w: 'dysania', real: 'Finding it very hard to get out of bed in the morning', fakes: ['A shortage of salt in the diet', 'Difficulty swallowing', 'A fear of the sunrise'] },
  { w: 'pogonotrophy', real: 'Growing a beard', fakes: ['Training performing dogs', 'Collecting pogo sticks', 'Arranging dried flowers'] },
  { w: 'brabble', real: 'To squabble noisily about something trivial', fakes: ['A beach made of shingle', 'To mumble in your sleep', 'To simmer gently'] },
  { w: 'fard', real: 'To paint the face with make-up', fakes: ['An old word for a sheep pen', 'A lump in the porridge', 'A slow, waddling walk'] },
  { w: 'lunting', real: 'Walking along while smoking a pipe', fakes: ['Hunting by moonlight', 'Loitering outside the pub', 'Throwing bread to ducks'] },
  { w: 'tatterdemalion', real: 'A person in ragged clothes', fakes: ['A Persian rug', 'A crumbling old castle', 'A lampshade with a fringe'] },
  { w: 'agelast', real: 'A person who never laughs', fakes: ['Someone who won\'t grow old', 'The last of a family line', 'A sculptor of marble statues'] },
  { w: 'lickpenny', real: 'Something that eats up money', fakes: ['A Victorian sweet-seller', 'A copper used to tip a porter', 'A copper-bottomed saucepan'] },
];
