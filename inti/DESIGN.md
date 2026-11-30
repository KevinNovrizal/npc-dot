# INTI — Dokumen Desain Singkat

## Ide
Satu makhluk, **Inti**, lahir di dunia kosong tanpa pengetahuan apa pun. Ia belajar
sendiri dari pengalaman, mencari ilmu karena rasa ingin tahu, membelah diri menjadi
klon saat pekerjaan menumpuk, lalu menyatu kembali sehingga semua ilmunya terkumpul
di satu kesatuan. Ia merancang dan mengubah rumahnya sendiri, dan **menulis kode
perilakunya sendiri** dalam bahasa mini *IntiScript*.

Pemain berperan sebagai pengamat (dan guru): melihat isi pikiran Inti, membaca
kodenya, dan boleh mengajarinya aturan baru yang akan ia uji sendiri.

## Jujur soal "tanpa batas"
Tidak ada program yang benar-benar bisa melakukan *apa pun*. Yang dibuat di sini
adalah sistem **terbuka (open-ended)**: ruang hal yang bisa ditemukan tidak punya
ujung yang ditulis tangan, karena dihasilkan secara prosedural dari *seed* dunia.

| Kemampuan | Cara kerjanya |
|---|---|
| Belajar | Q-learning: setiap aksi diberi nilai dari hasilnya (kenyang, tenaga, ilmu baru, bangunan). |
| Mencari ilmu | Rasa ingin tahu: bonus untuk aksi yang jarang dicoba dan hadiah besar untuk fakta baru. Kabut peta mendorong menjelajah. |
| Penemuan tanpa ujung | Alkimia prosedural: dua benda bisa digabung jadi benda baru (alat, makanan, bahan, gulungan ilmu), dan hasilnya bisa digabung lagi tanpa batas tingkat. Tiap dunia beda. |
| Membelah & menyatu | Inti membuat klon dengan peran (penjelajah, pengumpul, pembangun, peneliti). Tiap klon membawa salinan pikiran dan mencoba versi kode yang berbeda. Saat menyatu: fakta digabung, nilai Q dirata-rata sesuai pengalaman, dan kode terbaik dipakai. Ini evolusi paralel. |
| Mengubah rumah | Cetak biru rumah berevolusi mengikuti kebutuhan (jumlah klon, barang simpanan). Inti merancang beberapa kandidat, memilih yang terbaik, lalu membongkar/membangun. Dinding di-upgrade saat ia menemukan bahan lebih kuat. |
| Ngoding sendiri | IntiScript: aturan `JIKA kondisi MAKA aksi`. Inti memutasi kodenya, mengubah pengalaman (nilai Q) menjadi aturan baru, menguji tiap versi selama setengah hari, dan hanya menyimpan versi yang terbukti lebih baik. |

## v2: evolusi yang lebih dalam (offline)
- **IntiScript v2** adalah bahasa dengan ekspresi bebas (`+ - * < > DAN ATAU BUKAN`, kurung). Inti bisa:
  - menciptakan **KONSEP**, yaitu ide bernama yang dipakai ulang di aturan lain;
  - menciptakan **RUTIN**, yaitu kebiasaan baru yang dirangkai dari urutan aksi yang terbukti memberi hasil baik;
  - **ATUR**: mengubah parameter otaknya sendiri, seperti rasa ingin tahu, kecepatan belajar, keacakan, dan bobot setiap dorongan.
- Nama benda apa pun yang ia temukan otomatis menjadi kata baru yang bisa dipakai di kodenya.
- Kode diubah dengan *genetic programming* (mutasi pohon ekspresi, abstraksi, dan persilangan saat klon menyatu), lalu diuji setiap seperempat hari.
- **Benda punya sifat** (keras, gizi, tajam, panas, cahaya, energi). Jenis benda (makanan, alat, bahan, perangkat, gulungan) muncul dari sifatnya, bukan dari daftar tetap.
- **Perangkat** bisa dipasang Inti di dunia. Efeknya nyata dan berasal dari sifatnya: menerangi malam, mempercepat kerja, atau menghasilkan makanan.
- Batasnya: Inti tidak menulis kode program (JavaScript) baru. Ia menulis dan mengubah programnya sendiri dalam bahasa yang dijalankan dengan aman di dalam game, dan bahasa itu sudah cukup untuk membuat perilaku, konsep, dan kebiasaan yang tidak pernah ditulis tangan.

## v3: hewan, berburu, senjata, ternak, rakyat
- **Hewan punya genom:** ukuran, kecepatan, watak, kesuburan, hasil (susu/telur/wol), warna, jumlah kaki, dan corak. Spesies di tiap dunia diacak.
- **Evolusi alami:** setiap kelahiran mewarisi gen kedua induk dengan mutasi. Tubuh besar, kecepatan tinggi, dan sifat ganas butuh lebih banyak makan, jadi seleksi alam benar-benar bekerja. Kalau satu garis keturunan menyimpang cukup jauh, lahirlah **spesies baru**.
- **Senjata** tidak ada di daftar mana pun. Benda yang sifat tajam dan kerasnya tinggi otomatis menjadi senjata, misalnya hasil gabungan tulang dan batu.
- **Berburu:** Inti memilih sendiri metodenya (tangan kosong, senjata, berburu beramai-ramai dengan klon/warga, atau jerat yang dipasang) dan mencatat mana yang berhasil untuk tiap spesies. Hewan cepat lolos dan hewan ganas melawan balik.
- **Ternak:** hewan yang jinak dituntun ke kandang yang Inti rancang sendiri. Di sana hewan menghasilkan susu, telur, atau wol. Inti memilih induk terbaik (pembiakan selektif) sampai lahir **ras baru ciptaannya**.
- **Rakyat:** kalau makanan dan kasur cukup, klon bisa menetap sebagai warga dengan peran sendiri (pemburu, peternak, dan lain-lain). Setiap pagi para warga berbagi ilmu dengan Inti.

## Contoh IntiScript
```
JIKA kenyang < 25 MAKA makan
JIKA tenaga < 20 MAKA tidur
JIKA malam > 0 DAN kayu > 6 MAKA bangun
JIKA ilmu < 12 MAKA eksperimen
```
Sensor: `kenyang tenaga kayu batu serat buah jam malam ilmu`.
Aksi: `makan tidur jelajah kumpul pohon|batu|serat|buah|liat|kristal eksperimen buat bangun simpan tanam baca`.

Kode ini dijalankan oleh penerjemah yang aman di dalam game, jadi Inti tidak bisa
merusak HP atau mengakses internet.

## Tampilan
2D vektor bersih (seperti DOTS): rumput lembut, pohon bundar, air biru, Inti berupa
lingkaran bercahaya; klon lebih kecil dan terhubung benang tipis ke Inti. Kabut
menutupi area yang belum dijelajahi. Siang/malam.

## Rencana
1. **MVP (sekarang):** dunia, kebutuhan, Q-learning + rasa ingin tahu, alkimia
   prosedural, membelah/menyatu, rumah berevolusi, IntiScript yang berevolusi,
   panel Pikiran/Ilmu/Kode/Jurnal, simpan otomatis, APK Android.
2. **Berikutnya:** 2 Inti yang bisa bertukar ilmu, ancaman/cuaca, editor kode
   yang lebih lengkap (variabel, fungsi kecil).
3. **Opsional:** sambungan LLM supaya Inti bisa "berpikir" dengan bahasa dan menulis
   aturan yang lebih kaya. Butuh internet dan ada biaya API, jadi hanya kalau kamu mau.

## v4 — Dunia god-sim (sandbox)

Pemain menjadi kekuatan alam, bukan pengendali makhluk.

- **Peta 128×88 prosedural**: benua, laut, danau, gunung, bukit, hutan, gurun, salju, rawa. Tanah digambar pixel art (8×8 per petak) agar jenisnya mudah dibedakan; semua yang lain vektor.
- **Kuasa** (`src/sim/powers.ts`): kuas tanah (10 jenis), hujan, badai, pohon, semak, batu, kristal, hapus, manusia, makhluk baru, berkah, kutukan, petir, api, meteor, gempa, banjir, wabah, hasut perang, damaikan, persaudaraan.
- **Suku & kerajaan** (`src/sim/civ.ts`): keturunan Inti merantau menjadi suku (ilmunya ikut, dan penemuan mereka kembali ke Inti). Desa punya penduduk, lumbung, kayu, batu, prajurit; rumah dan ladang dibangun di peta; pohon dan batu benar-benar habis ditebang/ditambang. Wilayah diklaim; perantau mendirikan desa baru; ≥3 desa = kerajaan.
- **Ilmu tanpa daftar**: riset = menggabungkan bahan yang diketahui lewat alkimia yang sama dengan Inti. Senjata, alat, perangkat, perahu (bahan keras ≥7), obat muncul dari sifat. Zaman dinamai dari bahan yang mereka temukan.
- **Hukum yang berevolusi**: tiap suku punya aturan `JIKA var op k MAKA tindakan ×w`. Tiap 3 hari ia menguji mutasi; disahkan hanya kalau kemakmuran tidak memburuk.
- **Diplomasi**: opini antar suku (budaya, iman, perbatasan, dagang), sekutu, perang (pasukan berjalan, pertempuran, desa direbut), damai karena lelah perang, pecah saat suksesi atau ketidakpuasan, bersatu secara damai.
- **Alam** (`src/sim/nature.ts`): 4 musim (1 tahun = 8 hari), awan bergerak, hujan, badai petir, kemarau, kebakaran yang menjalar, banjir, gempa yang mengubah tanah, meteor berkristal, wabah yang menyebar lewat pedagang. Suku yang menyaksikan kuasa bisa mulai memuja dewa baru.
- **Sejarah**: semua peristiwa ditulis otomatis per tahun (tab Sejarah).

## v5: banyak Inti (src/sim/social.ts)

Dunia dimulai dengan 4 Inti (maks 7). Masing-masing punya `soul`: watak 9 sumbu yang bergeser oleh pengalaman,
perasaan (senang/marah/takut/bosan), hubungan per Inti (suka, percaya, dendam, rasa bersalah), tujuan buatan sendiri,
dan leksikon sendiri. Klon memakai jiwa Inti induknya dan punya `loyal`; klon yang kesetiaannya habis bisa membelot
dan menjadi Inti baru dengan dialek turunan.

Yang dirancang (aturan) vs yang muncul sendiri:
- Dirancang: daftar aksi sosial (bicara, bantu, curi, serang, bajak, rekrut), cara watak memberi bobot dorongan dan
  hadiah, rumus peluang setiap aksi, permainan penamaan (kata yang dipahami menguat, kata asing bisa ditiru dari konteks).
- Muncul: siapa berteman/bermusuhan dengan siapa, kata bersama dan susunan kalimat yang menyebar, tujuan mana yang
  disukai tiap Inti (`gv`), aksi mana yang terbukti memajukan tujuan (`links`), aturan kode yang ditanam/diajarkan
  antar-Inti lalu bertahan atau dibuang lewat uji A/B, pembelotan klon.

Inti bisa mengabaikan aturan kodenya sendiri (peluang dari sabar & bosan), dan emosi kuat bisa mengalahkan kode.
`bajak` menanam aturan bertanda `by` ke kode Inti lain; korban bisa menyadarinya di akhir epoch atau saat
memberi barang tanpa alasan. Simpanan v5: `inti.save.v5`.
