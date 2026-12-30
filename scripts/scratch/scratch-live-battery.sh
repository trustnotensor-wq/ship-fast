#!/bin/bash
# Live battery: old prod pipeline vs new Jev staging.
# Usage: bash scratch-live-battery.sh
while IFS='|' read -r expected prompt; do
  body=$(printf '%s' "{\"prompt\":$(python3 -c "import json,sys;print(json.dumps(sys.argv[1]))" "$prompt")}")
  prod=$(curl -sS -X POST 'https://ship-fast.ai/api/prompt-language' -H 'Content-Type: application/json' -d "$body" --max-time 20 | python3 -c "import json,sys;d=json.load(sys.stdin);print(d.get('code','ERR'),d.get('confidence',''))" 2>/dev/null || echo "HTTP_ERR")
  stag=$(curl -sS -X POST 'https://staging.ship-fast.ai/api/prompt-language' -H 'Content-Type: application/json' -d "$body" --max-time 20 | python3 -c "import json,sys;d=json.load(sys.stdin);print(d.get('code','ERR'),d.get('confidence',''))" 2>/dev/null || echo "HTTP_ERR")
  pm="OK"; sm="OK"
  [ "${prod%% *}" != "$expected" ] && pm="BAD"
  [ "${stag%% *}" != "$expected" ] && sm="BAD"
  printf "%-9s prod=%-14s[%s] stag=%-14s[%s] %s\n" "$expected" "$prod" "$pm" "$stag" "$sm" "${prompt:0:55}"
done <<'EOF'
pt|Site para uma padaria artesanal com encomendas online
pt|quero um site moderno para minha loja de roupas femininas
pt|Crie um site para o meu restaurante em Lisboa com reservas
pt|site pra dentista
pt|preciso de uma landing page para minha academia
pt|Site de portfólio para fotógrafa de casamento
pt|Faça um site para minha confeitaria
pt|quero criar um site pro meu negocio de açai
fr|Site pour une boulangerie artisanale avec commande en ligne
fr|Je veux un site moderne pour mon salon de coiffure à Paris
fr|créer un site pour mon entreprise de plomberie
es|Sitio web para una panadería artesanal con pedidos en línea
es|quiero una página para mi tienda de ropa
es|Necesito un sitio para mi restaurante mexicano
it|Sito per una pasticceria artigianale con ordini online
it|Voglio un sito moderno per il mio negozio
de|Website für meine Bäckerei mit Online-Bestellung
en|a modern website for my neighborhood gym with membership plans
en|French bakery website with online ordering
en|landing page for a Portuguese restaurant in Porto
hi|मेरे स्थानीय जिम के लिए एक आधुनिक वेबसाइट बनाएं
hi|मेरी दुकान के लिए एक वेबसाइट चाहिए
hinglish|mere local gym ke liye ek powerful modern website banao
ta|எனது கடைக்கு ஒரு இணையதளம் உருவாக்குங்கள்
pt|site para escola de francês em São Paulo
en|website for a Portuguese bakery in Brooklyn
ja|私のベーカリーのためのモダンなウェブサイトを作って
pt|padaria
fr|un site pour ma fromagerie
pt|faz um site ae
EOF
