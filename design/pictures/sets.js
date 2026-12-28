const SETS = {
 books: { intro: 'None of these are epic fantasy, and none are grim. Eight I think you\'d actually finish:',
  items: BOOKS.map(([c,t,a,s]) => ({ img: `covers/${c}.jpg`, t, by: a, s: s.replace(/^is the one/, 'The one').replace(/^is about/, 'About').replace(/^is a /, 'A ').replace(/^is the odd/, 'The odd').replace(/^is a caseworker/, 'A caseworker').replace(/^follows/, 'Follows').replace(/^starts/, 'Starts').replace(/^if /, 'If '), tall: true })) },
 places: { intro: 'Five places worth your evening in Lisbon, roughly in the order I\'d do them:',
  items: [
   { img:'places/tom.jpg', t:'Time Out Market', by:'Cais do Sodré', s:'A big food hall with stalls from the city\'s good kitchens under one roof. Go early, grab a long table, and graze.' },
   { img:'places/belem.jpg', t:'Pastéis de Belém', by:'Belém', s:'The custard tarts everyone else copies, still warm from the oven. Eat them at the counter with cinnamon on top.' },
   { img:'places/lx.jpg', t:'LX Factory', by:'Alcântara', s:'An old textile works full of bookshops, bars and studios. Best on a Sunday for the market.' },
   { img:'places/monte.jpg', t:'Miradouro da Senhora do Monte', by:'Graça', s:'The highest viewpoint in the city and the quietest at sunset. Bring something to drink.' },
   { img:'places/alfama.jpg', t:'Alfama', by:'old town', s:'Get lost in the steep lanes, then find a small fado house for dinner.' },
  ] },
};
const SET = SETS[new URLSearchParams(location.search).get('set') || 'books'];
