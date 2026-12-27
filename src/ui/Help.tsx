import { useEffect, useRef, useState } from 'react'
import { ui } from '../core/store.ts'
import { icons } from './icons.tsx'

const TEXT = {
  en: {
    title: 'How to use',
    about: 'Jaadu Haath means “magic hands”. Your webcam sees your hands, and thousands of glowing particles follow them. There is no controller and nothing to install.',
    start: 'Start in three steps',
    steps: ['Open this page on a laptop or computer.', 'Press “Use my hands” and allow the camera.', 'Hold your hand up, about an arm’s length from the camera.'],
    moves: 'Four moves',
    gestures: [['Pinch and hold, then let go', 'A star is born'], ['Make a fist', 'A black hole pulls everything in'], ['Open your palm', 'A supernova explodes'], ['Move two hands apart', 'The galaxy stretches']],
    first: 'Try this first: make a fist, wait three seconds, then open your hand.',
    mouse: 'No camera? Press “Use mouse or touch”, pick an effect at the bottom, then press and hold on the screen.',
    uses: 'What can you do with it?',
    list: [['Make reels', 'Press Record for a 10-second video with sound. Your face is not in it.'], ['Light up an event', 'Put it on a big screen and let visitors play.'], ['Play and relax', 'Switch between Galaxy, Fire and Ocean, with sound that follows your hands.']],
    privacy: 'Your camera is private. The video is processed on your own device and never uploaded.',
    close: 'Got it',
  },
  hi: {
    title: 'कैसे इस्तेमाल करें',
    about: 'आपका कैमरा आपके हाथ पहचानता है और हज़ारों चमकते कण उनके साथ चलते हैं। न कोई रिमोट चाहिए, न कुछ इंस्टॉल करना है।',
    start: 'तीन कदम में शुरू करें',
    steps: ['यह पेज लैपटॉप या कंप्यूटर पर खोलें।', '“Use my hands” दबाएँ और कैमरे की इजाज़त दें।', 'हाथ को कैमरे से लगभग एक हाथ की दूरी पर रखें।'],
    moves: 'चार इशारे',
    gestures: [['चुटकी बनाकर रोकें, फिर छोड़ें', 'नया तारा बनता है'], ['मुट्ठी बंद करें', 'ब्लैक होल सब कुछ खींचता है'], ['हथेली खोलें', 'सुपरनोवा का धमाका होता है'], ['दोनों हाथ दूर ले जाएँ', 'गैलेक्सी खिंचती है']],
    first: 'सबसे पहले यह करें: मुट्ठी बनाएँ, तीन सेकंड रुकें, फिर हाथ खोल दें।',
    mouse: 'कैमरा नहीं है? “Use mouse or touch” दबाएँ, नीचे से इफ़ेक्ट चुनें और स्क्रीन पर दबाकर रखें।',
    uses: 'इससे क्या कर सकते हैं?',
    list: [['रील्स बनाएँ', 'Record दबाएँ, आवाज़ के साथ 10 सेकंड का वीडियो बनेगा। उसमें आपका चेहरा नहीं आता।'], ['इवेंट में लगाएँ', 'बड़ी स्क्रीन पर चलाएँ और लोगों को खेलने दें।'], ['खेलें और सुकून पाएँ', 'Galaxy, Fire और Ocean बदलकर देखें, आवाज़ भी हाथों के साथ बदलती है।']],
    privacy: 'आपका कैमरा सुरक्षित है। वीडियो आपके ही डिवाइस पर रहता है, कहीं अपलोड नहीं होता।',
    close: 'समझ गया',
  },
} as const
const MOVES = ['star', 'hole', 'nova', 'stretch'] as const
const close = () => ui().set({ help: false })

export function Help() {
  const [lang, setLang] = useState<'en' | 'hi'>(() => (navigator.language.startsWith('hi') ? 'hi' : 'en'))
  const box = useRef<HTMLDialogElement>(null)
  useEffect(() => { const d = box.current!; d.showModal(); return () => d.close() }, [])
  const t = TEXT[lang]
  return (
    <dialog ref={box} className="help" lang={lang} aria-labelledby="help-title" onCancel={(e) => { e.preventDefault(); close() }} onClick={(e) => { if (e.target === box.current) close() }}>
      <div className="page">
        <header>
          <h2 id="help-title">{t.title}</h2>
          <button className="lang" lang={lang === 'en' ? 'hi' : 'en'} onClick={() => setLang(lang === 'en' ? 'hi' : 'en')}>{lang === 'en' ? 'हिंदी में पढ़ें' : 'Read in English'}</button>
          <button className="icon" aria-label="Close" onClick={close}>{icons.close}</button>
        </header>
        <p>{t.about}</p>
        <h3>{t.start}</h3>
        <ol>{t.steps.map((s) => <li key={s}>{s}</li>)}</ol>
        <h3>{t.moves}</h3>
        <ul className="moves">{t.gestures.map(([a, b], i) => <li key={a}>{icons[MOVES[i]]}<span><b>{a}</b>{b}</span></li>)}</ul>
        <p className="first">{t.first}</p>
        <p>{t.mouse}</p>
        <h3>{t.uses}</h3>
        <ul className="uses">{t.list.map(([a, b]) => <li key={a}><b>{a}</b>{b}</li>)}</ul>
        <p className="soft">{t.privacy}</p>
        <button className="primary" onClick={close}>{t.close}</button>
      </div>
    </dialog>
  )
}
