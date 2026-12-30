# Generation Audit — expectation vs result

- **Scope:** all sessions in the dev Convex deployment (`adventurous-mastiff-582`), snapshot taken 2026-08-30.
- **Rows:** 106 sessions, latest preview version per session.
- **Method:** structural HTML checks per brief category — not visual judgment.
- **System prompt:** generations were produced with the **`ART_DIRECTOR_PROMPT`** system prompt. The style is a client-side dev toggle (`Simple / Art Dir.` switch next to the Random button, `src/lib/home/prompt-style.ts`); the default and the state observed during this audit are `art-director` (`aria-checked=true` on 2026-08-30). It is **not persisted per session** in Convex, so per-row attribution is not possible from the DB — all rows assume the toggle stayed in its default position during the cohort runs.
- **Media expectation:** software must have NO stock photos (rule added 2026-08-30, these rows predate it); commerce/local/other must have images; content: images optional.
- **Key structure expectation:** software = table/dashboard present; e-commerce = product grid AND price; content = articles or subscribe; local = location/contact.

**Overall:** 106 generations — ✅ 46 · ⚠️ 29 · ❌ 31

## software (26)

| Session ID                         | Brief                                      | Nav | CTA | Footer | Mobile | Media | Key structure | Verdict |
| ---------------------------------- | ------------------------------------------ | --- | --- | ------ | ------ | ----- | ------------- | ------- |
| `kh72hja191vw1krpzkj3j4m5d18dffz2` | ’re building a headless CMS that lets indi | ✅  | ✅  | ✅     | ✅     | ❌    | ❌            | ❌      |
| `kh73hxssp08q8gmh0tcy1r1stn8dfvkv` | 're creating a lightweight team chat tool  | ✅  | ✅  | ✅     | ✅     | ✅    | ❌            | ⚠️      |
| `kh73wb59q6g3n5x9qebpn97db98df7qm` | ’re launching a low‑code database builder  | ✅  | ✅  | ❌     | ✅     | ❌    | ✅            | ❌      |
| `kh74r97gz411gnrge4zhahbe458df147` | a project‑management app for freelancers i | ✅  | ✅  | ❌     | ✅     | ❌    | ✅            | ❌      |
| `kh75bqrgymewjwbzt90dmq63vd8de1g4` | ’re launching an AI‑powered writing assist | ✅  | ✅  | ✅     | ✅     | ❌    | ❌            | ❌      |
| `kh75c4zj363bvpzzyv7a4zc5b58dersn` | ’re a small‑business email automation SaaS | ✅  | ✅  | ❌     | ✅     | ❌    | ✅            | ❌      |
| `kh77qptk2b5nxndqf8bedg0zth8dfakb` | 're a tech‑savvy startup in Seattle buildi | ✅  | ✅  | ❌     | ✅     | ❌    | ✅            | ❌      |
| `kh789qprkr0xyatc75v1z68p6h8dfwax` | a small invoicing app that lets freelance  | ✅  | ✅  | ❌     | ✅     | ❌    | ✅            | ❌      |
| `kh78v52n4f0y37ckpqw8c3n8jx8dfz69` | 'm launching a log aggregation platform th | ❌  | ✅  | ❌     | ✅     | ✅    | ❌            | ❌      |
| `kh78vbqmtr9kzwfnn36a3srpns8d82zh` | Build a fitness app landing page with pric | ✅  | ✅  | ✅     | ✅     | ❌    | ❌            | ❌      |
| `kh7a1kpfg2hhbydz2y0c7bsvkh8de7kj` | built a CI/CD pipeline tool that automates | ✅  | ✅  | ❌     | ✅     | ❌    | ❌            | ❌      |
| `kh7abja1b2cfgqmc9agqeb0s7d8dex4c` | 're building a lightweight CRM that lets b | ✅  | ✅  | ❌     | ✅     | ✅    | ✅            | ⚠️      |
| `kh7aceb7c3ep9cr5v1g4nw07xs8de5tv` | a freelance graphic design studio in Seatt | ✅  | ✅  | ❌     | ✅     | ❌    | ✅            | ❌      |
| `kh7amphaz10ns16t0ztdf7z8n98dedf0` | 're launching an AI writing assistant that | ✅  | ✅  | ✅     | ✅     | ❌    | ❌            | ❌      |
| `kh7b061r991qhse83gzkfmbbh18de6as` | 'm building a project management app that  | ✅  | ✅  | ❌     | ✅     | ✅    | ✅            | ⚠️      |
| `kh7bagz738mkf958565s6a770x8de4v7` | ’re a bookkeeping firm in Brooklyn helping | ✅  | ✅  | ❌     | ✅     | ❌    | ❌            | ❌      |
| `kh7bf9bcyr9fr66w1c30famjdn8df4g3` | provide a CI/CD pipeline tool that automat | ✅  | ✅  | ❌     | ✅     | ✅    | ✅            | ⚠️      |
| `kh7c8vbjndftpjfbknksvnwdnd8dekf4` | ’m building a project‑management app that  | ✅  | ✅  | ❌     | ✅     | ✅    | ❌            | ❌      |
| `kh7cce4408a6a9tqgbxp61c1td8dfha8` | a low-code database builder that lets smal | ✅  | ✅  | ❌     | ✅     | ❌    | ✅            | ❌      |
| `kh7cf2k9b4x3p9s7xns7m5g0d58defwq` | create a tool that builds personalized onb | ✅  | ✅  | ❌     | ✅     | ✅    | ✅            | ⚠️      |
| `kh7e68q528b97sfn1dks4rag1h8dem81` | a cloud cost monitoring dashboard that hel | ✅  | ✅  | ❌     | ✅     | ✅    | ✅            | ⚠️      |
| `kh7eak3esq3e7x1cz0b261g7jh8de60d` | ’m creating a feature‑flag SaaS for indie  | ✅  | ✅  | ❌     | ✅     | ✅    | ✅            | ⚠️      |
| `kh7eq2cms13nf8jentfge3b2cd8df5cw` | 're launching a headless CMS that lets con | ✅  | ✅  | ✅     | ✅     | ❌    | ❌            | ❌      |
| `kh7f0rkck17qh3p31bcrk0db3n8ded1v` | ’re building a tool to help small business | ✅  | ✅  | ❌     | ✅     | ✅    | ❌            | ❌      |
| `kh7f658aqpxv8atephry7nmkb58df4n7` | A premium SaaS landing page for an AI-powe | ✅  | ✅  | ❌     | ✅     | ❌    | ❌            | ❌      |
| `kh7f66vw243n14pdytcvbrr46s8dfgzj` | offer a session replay analytics tool for  | ✅  | ✅  | ❌     | ✅     | ❌    | ✅            | ❌      |

## ecommerce (25)

| Session ID                         | Brief                                      | Nav | CTA | Footer | Mobile | Media | Key structure | Verdict |
| ---------------------------------- | ------------------------------------------ | --- | --- | ------ | ------ | ----- | ------------- | ------- |
| `kh7018v884eq67zckvw5c0s9c18dew45` | a small sustainable skincare line out of P | ✅  | ✅  | ✅     | ✅     | ✅    | ✅            | ✅      |
| `kh70pydy33gztvw2hv5d81rh7s8dff32` | a cozy board game shop in Portland         | ✅  | ✅  | ❌     | ✅     | ✅    | ❌            | ❌      |
| `kh70syhq7396jsdm6ssnxj73998dfnps` | a cycling gear shop in Portland            | ✅  | ✅  | ❌     | ✅     | ✅    | ✅            | ⚠️      |
| `kh70yx7kenje6x7n2x5jvbfbbs8dec94` | ’re a tiny artisanal chocolate shop in Por | ✅  | ✅  | ✅     | ✅     | ✅    | ❌            | ⚠️      |
| `kh7127bztmq1sdd179ayd8mtvd8dffz4` | Family‑owned auto body shop in Portland fi | ✅  | ✅  | ✅     | ✅     | ✅    | ❌            | ⚠️      |
| `kh71a32mczvs8csjf73h8cpk4h8depm7` | ell high‑quality art prints of vintage com | ✅  | ✅  | ✅     | ✅     | ✅    | ✅            | ✅      |
| `kh73gp6c7g5nw0sn8aa9rtf2ps8d9ekt` | An e-commerce homepage for a sustainable f | ✅  | ✅  | ✅     | ✅     | ✅    | ✅            | ✅      |
| `kh75t43gwexkyyz72qamacjta58deeer` | 'm launching an online plant shop that cur | ✅  | ✅  | ✅     | ✅     | ✅    | ✅            | ✅      |
| `kh7644phxbb474sg894s8wmqcx8dfay4` | a boutique fountain pen shop               | ✅  | ✅  | ✅     | ✅     | ✅    | ✅            | ✅      |
| `kh76ctvm56ps2mdjr0n6gkcaes8deqrk` | a shop selling modular synth modules for b | ✅  | ✅  | ❌     | ✅     | ✅    | ✅            | ⚠️      |
| `kh76dwfjrcs4650p58nr0nf1cx8debq5` | ’m launching a digital magazine for vintag | ✅  | ✅  | ✅     | ✅     | ✅    | ❌            | ⚠️      |
| `kh76yaxed8f9707xtkma5s36vd8dex7q` | a tiny chocolate shop in Portland that han | ✅  | ✅  | ✅     | ✅     | ✅    | ❌            | ⚠️      |
| `kh789ae2yjh055dyx365f5cen58dfgqc` | ell handcrafted silver and gemstone rings  | ✅  | ✅  | ✅     | ✅     | ✅    | ✅            | ✅      |
| `kh78sxkw1hct5ynkgy7mk136an8deray` | ell all-natural skincare for sensitive ski | ✅  | ✅  | ✅     | ✅     | ✅    | ✅            | ✅      |
| `kh794pxkn9mp125s9fr9emqr418df8d7` | a family‑owned auto body shop in Springfie | ✅  | ✅  | ❌     | ✅     | ✅    | ❌            | ❌      |
| `kh79797qqb8rrrq02gesfngc7h8daz76` | An e-commerce homepage for a sustainable f | ✅  | ✅  | ✅     | ✅     | ✅    | ❌            | ⚠️      |
| `kh79d36eanmc3hmehvz4kb9tyn8df17b` | a boutique selling hand‑crafted            | ✅  | ✅  | ✅     | ✅     | ✅    | ✅            | ✅      |
| `kh79pc5s0k8ywxh8k1ts6rwa9n8d9kes` | Build an e-commerce store for handmade jew | ✅  | ✅  | ❌     | ❌     | ✅    | ✅            | ❌      |
| `kh79sj1z583hfvzn8zgywr8fan8dfer0` | ell custom retro movie poster prints for c | ✅  | ✅  | ✅     | ✅     | ✅    | ❌            | ⚠️      |
| `kh7ay13c90m9j9e1c92f93sns18d8gmz` | A cozy artisan bakery in Lyon with an onli | ✅  | ✅  | ✅     | ❌     | ✅    | ✅            | ⚠️      |
| `kh7cppqap8zbfsy4ebr6pmqjfh8dfzwg` | An e-commerce homepage for a sustainable f | ✅  | ✅  | ✅     | ✅     | ✅    | ❌            | ⚠️      |
| `kh7d8a7hwtxwrkk1ykbp3h5gjn8deks8` | 're a cozy coffee shop in Brooklyn         | ✅  | ✅  | ✅     | ✅     | ✅    | ✅            | ✅      |
| `kh7dv9rbhz9yzd9hdew3vanqjd8deaxw` | a cozy board game shop in Portland         | ✅  | ✅  | ✅     | ✅     | ✅    | ❌            | ⚠️      |
| `kh7dxr6qw60jt8jyxw9ccejav98dfppv` | a board game shop in Portland              | ✅  | ✅  | ✅     | ✅     | ✅    | ✅            | ✅      |
| `kh7e3m1jt7bb7b5by2w2tv39r58de423` | ell high‑end cycling gear for weekend ride | ✅  | ✅  | ✅     | ✅     | ✅    | ✅            | ✅      |

## content (21)

| Session ID                         | Brief                                      | Nav | CTA | Footer | Mobile | Media | Key structure | Verdict |
| ---------------------------------- | ------------------------------------------ | --- | --- | ------ | ------ | ----- | ------------- | ------- |
| `kh70bjk02dj5spf5ek12tzfxph8dar50` | A travel blog homepage with destination ca | ✅  | ✅  | ✅     | ✅     | ✅    | ✅            | ✅      |
| `kh70rr379nc7daggsm7qfwmvkd8dacky` | A travel blog homepage with destination ca | ✅  | ✅  | ❌     | ✅     | ✅    | ✅            | ⚠️      |
| `kh73b71anpk4b2yhpx81kpmvgh8de6b4` | a weekly marketing newsletter for indie ga | ✅  | ✅  | ❌     | ✅     | ✅    | ✅            | ⚠️      |
| `kh73h7xe86vmqm84h3sqd3r7jn8dbj57` | A travel blog homepage with destination ca | ✅  | ✅  | ✅     | ✅     | ✅    | ✅            | ✅      |
| `kh74g2tqng0y5qe017bds2wyvs8db9vn` | A travel blog homepage with destination ca | ✅  | ✅  | ✅     | ✅     | ✅    | ✅            | ✅      |
| `kh75g7tre9b84rkkcg5dne88xx8dbx8f` | A travel blog homepage with destination ca | ✅  | ✅  | ✅     | ✅     | ✅    | ✅            | ✅      |
| `kh75kzs8txka32qpjnmep9yzmx8df11c` | 'm writing a language learning blog for bu | ✅  | ✅  | ✅     | ✅     | ✅    | ✅            | ✅      |
| `kh78qq7etb12hdaetdjxb4rxq18df6jk` | 're launching a monthly online magazine fo | ✅  | ✅  | ✅     | ✅     | ✅    | ✅            | ✅      |
| `kh79hr31nzvbkh3kp9gtk47a258dfhkm` | A travel blog homepage with destination ca | ✅  | ✅  | ✅     | ✅     | ✅    | ✅            | ✅      |
| `kh79qgkzdrnte0zmdpwab0xh6s8danjq` | A travel blog homepage with destination ca | ✅  | ✅  | ✅     | ✅     | ✅    | ✅            | ✅      |
| `kh7a6s1715gnt7xh59htben7498df2y1` | a weekly marketing newsletter for indie st | ✅  | ✅  | ✅     | ✅     | ✅    | ✅            | ✅      |
| `kh7b8nb0y66n8qn7h71yq0jv3x8db0m8` | A travel blog homepage with destination ca | ✅  | ✅  | ✅     | ✅     | ✅    | ✅            | ✅      |
| `kh7b9n1r3331d8paj0mns7v7vx8deatm` | a productivity tips newsletter for busy re | ✅  | ✅  | ❌     | ✅     | ✅    | ✅            | ⚠️      |
| `kh7bp9vfddhbfym34t0d96xagd8df9eb` | a weekly book review newsletter for indie  | ✅  | ✅  | ✅     | ✅     | ✅    | ✅            | ✅      |
| `kh7c3hm21enrtvnv9837jkagh98dexmk` | a YouTube channel teaching beginner guitar | ✅  | ✅  | ✅     | ✅     | ✅    | ✅            | ✅      |
| `kh7cqm6aw99y0dcdypeyh7r8fd8dbswv` | A travel blog homepage with destination ca | ✅  | ✅  | ✅     | ✅     | ✅    | ✅            | ✅      |
| `kh7dhdg0rcs67ra3hfaph59k5n8dfp23` | a YouTube channel teaching beginners how t | ✅  | ✅  | ❌     | ✅     | ✅    | ✅            | ⚠️      |
| `kh7ek55dfmkx40x0hb3dtjj7ks8dfc4g` | A travel blog homepage with destination ca | ✅  | ✅  | ✅     | ✅     | ✅    | ✅            | ✅      |
| `kh7eyh66yq267mxqf171v0hbts8de5hm` | 'm starting a food recipe blog that focuse | ✅  | ✅  | ✅     | ✅     | ✅    | ✅            | ✅      |
| `kh7f4r7bb9cqm4db6nzyrqhqp98de7jh` | 'm launching a weekly newsletter teaching  | ✅  | ✅  | ✅     | ✅     | ✅    | ✅            | ✅      |
| `kh7fxr9g7c47t4sge8y3yvhxc98d86k3` | A travel blog homepage with destination ca | ✅  | ✅  | ✅     | ✅     | ✅    | ✅            | ✅      |

## local (8)

| Session ID                         | Brief                                      | Nav | CTA | Footer | Mobile | Media | Key structure | Verdict |
| ---------------------------------- | ------------------------------------------ | --- | --- | ------ | ------ | ----- | ------------- | ------- |
| `kh770sgsv7kp3xysr4w1896j198dfzk2` | a quiet yoga studio in Asheville           | ✅  | ✅  | ✅     | ✅     | ✅    | ✅            | ✅      |
| `kh77t9dsc06mr84v9eexmjystn8df6t2` | a cleaning crew in Brooklyn that specializ | ✅  | ✅  | ✅     | ✅     | ✅    | ✅            | ✅      |
| `kh78gsav1e6z3z0993p197r6v98dfbmy` | ’re a local moving company in Seattle      | ✅  | ✅  | ✅     | ✅     | ✅    | ✅            | ✅      |
| `kh7ajw09vmcsytx7c6fmbf05vh8dff6n` | ’re a taco truck in downtown Seattle servi | ✅  | ✅  | ✅     | ✅     | ✅    | ✅            | ✅      |
| `kh7bntsj8t7mssjw5scxd39d7h8df7m8` | a pet grooming salon in Portland           | ✅  | ✅  | ✅     | ✅     | ✅    | ✅            | ✅      |
| `kh7bzv44q9gs0fpctdye15z4ws8df1eg` | ’re a pet grooming salon in Portland       | ✅  | ✅  | ✅     | ✅     | ✅    | ✅            | ✅      |
| `kh7ektyametypjqw8nf4fcy1518dffqs` | ’re a digital marketing agency in Portland | ✅  | ✅  | ✅     | ✅     | ✅    | ✅            | ✅      |
| `kh7f435ky35fpgc45tfq4x7wdh8deny7` | 'm a wedding photographer in Asheville     | ✅  | ✅  | ✅     | ✅     | ✅    | ✅            | ✅      |

## other (26)

| Session ID                         | Brief                                      | Nav | CTA | Footer | Mobile | Media | Key structure | Verdict         |
| ---------------------------------- | ------------------------------------------ | --- | --- | ------ | ------ | ----- | ------------- | --------------- |
| `kh70v4g5rcrh41cswt4vtytp2d8det92` | offer mobile massage therapy in Portland   | ✅  | ✅  | ✅     | ✅     | ✅    | ✅            | ✅              |
| `kh715c61hbh56ytpn37v1r9jch8d9fzs` | नेपालमा आधारित फिनटेक स्टार्टअपको लागि मिश | ✅  | ✅  | ❌     | ❌     | ✅    | ✅            | ❌              |
| `kh72y743mfb25x8ng3y04yt2ps8d8wqd` | No                                         | ✅  | ✅  | ❌     | ✅     | ✅    | ✅            | ⚠️              |
| `kh739tx32yg6xbx1wwyn5p66px8d845h` | Build a website for a bakery with about an | ✅  | ✅  | ❌     | ✅     | ✅    | ✅            | ⚠️              |
| `kh73cd0jbvsk4kd6wm92atbxf58dezgx` | 'm building an AI‑powered documentation ge | ✅  | ✅  | ✅     | ✅     | ✅    | ✅            | ✅              |
| `kh74dqh5ft46nspmx8zyhk4y618d8b23` | नेपालमा आधारित फिनटेक स्टार्टअपको लागि मिश | ✅  | ✅  | ✅     | ❌     | ✅    | ✅            | ⚠️              |
| `kh74kgzx0xycptwgct54b2wpvd8d94e3` | Build a landing page for a French bakery w | ✅  | ✅  | ✅     | ✅     | ✅    | ✅            | ✅              |
| `kh753k8g04zf0ck7sy891j242x8dc63c` | मंदिर ट्रस्ट और दान लेने का पृष्ठ          | ✅  | ✅  | ✅     | ✅     | ✅    | ✅            | ✅              |
| `kh75fq5m53b4cy6j9zsg3wk6t98d9w6n` | Build a website for a bakery with about an | ✅  | ✅  | ❌     | ✅     | ✅    | ✅            | ⚠️              |
| `kh76wmm8bkpznw5b4xd1dxwcyd8dagng` | एक चार्टर्ड अकाउंटेंट अभ्यास के लिए भरोसेम | ✅  | ✅  | ✅     | ✅     | ✅    | ✅            | ✅              |
| `kh77hzs9zr9gcakqffe3fw4q558d996n` | Build a bakery website                     | ✅  | ✅  | ❌     | ❌     | ✅    | ✅            | ❌              |
| `kh781gzp8zn81awkh364hne9k98de389` | an invoice generator for freelancers who n | ❌  | ✅  | ❌     | ✅     | ✅    | ❌            | ❌              |
| `kh78tz2s52x7myrkh3nzp8tedx8d9a66` | Build a website for a bakery with about an | ✅  | ✅  | ❌     | ✅     | ✅    | ✅            | ⚠️              |
| `kh7abj0yakcywgnbj7kdnz3dbn8d9e1c` | Build a landing page for a French bakery w | ✅  | ✅  | ❌     | ❌     | ✅    | ✅            | ❌              |
| `kh7ajm2xs7mcqwb7rk4xy630118d895g` | नेपालमा आधारित फिनटेक स्टार्टअपको लागि मिश | ✅  | ✅  | ✅     | ❌     | ✅    | ✅            | ⚠️              |
| `kh7ap0d4tgjmepcdr0se8ebbg98d902j` | Build a multi-page website for a coffee ro | —   | —   | —      | —      | —     | —             | ❌ empty output |
| `kh7ay3fwn0wjjc9q8nwf7292cn8d9y3b` | Build a bakery website                     | —   | —   | —      | —      | —     | —             | ❌ empty output |
| `kh7b1kxeeqrgrzm5f4ygtg16zs8ddp9e` | मिठाइयों और बेकरी की एक श्रृंखला का लैंडिं | ✅  | ✅  | ✅     | ✅     | ✅    | ✅            | ✅              |
| `kh7c75sr028fsxfbqsnat2w4fx8d9vy4` | Crée une plateforme de cours en ligne avec | ✅  | ✅  | ❌     | ❌     | ✅    | ✅            | ❌              |
| `kh7cdncayv9h2n2jxge94y2z958dcvw9` | এটা বিহু আৰু অসমীয়া লোক-সংস্কৃতি উৎসৱৰ la | ✅  | ✅  | ✅     | ✅     | ✅    | ✅            | ✅              |
| `kh7cq9fd7n1ybgha43s4ns5e1d8d9ddm` | Build a multi-page website for a coffee ro | ✅  | ✅  | ✅     | ✅     | ✅    | ✅            | ✅              |
| `kh7cqxypc1k2van7dydzas91r98d8ce7` | Build a website for a bakery with about an | ✅  | ✅  | ❌     | ✅     | ✅    | ✅            | ⚠️              |
| `kh7cvtz0v745sm9znkhvsb7zhn8dee98` | 'm building an invoice generator for freel | ✅  | ✅  | ✅     | ✅     | ✅    | ✅            | ✅              |
| `kh7d3t1406khxsk0m8tjqkpd558ddfzx` | નવરાત્રિ ગરબા અને દાંડિયા કાર્યક્રમ આયોજકન | ✅  | ✅  | ✅     | ✅     | ✅    | ✅            | ✅              |
| `kh7ek7tskgqam10x4qkqr93d098d97xq` | Crée une plateforme de cours en ligne avec | ✅  | ✅  | ❌     | ❌     | ✅    | ✅            | ❌              |
| `kh7fgkfbbachkq5b96dx3mch498d82gd` | Landing page for a coffee roastery with su | ✅  | ✅  | ❌     | ❌     | ✅    | ✅            | ❌              |

## Findings

1. **E-commerce: missing prices.** Only ~64% of shops contain any price signal — a shop homepage with zero prices is the recurring hole (board game, chocolate, poster, jewelry shops). Photos and product grids are nearly always present.
2. **Software is the worst category:** 62% received stock photos (the bug fixed in `src/features/generation/server/generation-runner.ts` on 2026-08-30), only 54% contain any table/data structure, worst footers (23%).
3. **Footer is the most-dropped universal element** (23–80% presence by category).
4. **8 builds are missing the viewport meta tag** — broken on mobile.
5. **2 empty outputs** (coffee roastery multi-page, bakery) despite `preview_ready` status.
6. **Local businesses: 8/8 clean.**

## Raw HTML artifacts

Each session's latest preview HTML: `/tmp/gen-eval/<session-id>.html` (manifest: `/tmp/gen-eval/manifest.json`, per-row checks: `/tmp/gen-eval/analysis.json`).
