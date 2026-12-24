"""Everything the customer reads is written here. No model text ever reaches a customer."""


def rupees(paise: int) -> str:
    whole, cents = divmod(paise, 100)
    digits = str(whole)
    head, tail = digits[:-3], digits[-3:]
    groups = []
    while head:
        groups.insert(0, head[-2:])
        head = head[:-2]
    return "₹" + ",".join([*groups, tail]) + (f".{cents:02d}" if cents else "")


T = {
    "greeting": {
        "en": "Hello! Send the part name, your bike model and how many you need.",
        "ta": "வணக்கம்! பாகத்தின் பெயர், வண்டி மாடல், எத்தனை வேண்டும் என்று அனுப்புங்கள்.",
        "hi": "नमस्ते! पार्ट का नाम, गाड़ी का मॉडल और कितने चाहिए, लिखकर भेजिए।"},
    "choice": {
        "en": 'Which one do you need for "{item}"?',
        "ta": '"{item}" - இதில் எது வேண்டும்?',
        "hi": '"{item}" - इनमें से कौन सा चाहिए?'},
    "quantity": {
        "en": "How many {item} do you need?",
        "ta": "{item} எத்தனை வேண்டும்?",
        "hi": "{item} कितने चाहिए?"},
    "details": {
        "en": 'I couldn\'t find "{item}". What is the part name and bike model?',
        "ta": '"{item}" கிடைக்கவில்லை. பாகத்தின் பெயரும் வண்டி மாடலும் என்ன?',
        "hi": '"{item}" नहीं मिला। पार्ट का नाम और गाड़ी का मॉडल क्या है?'},
    "sent": {
        "en": "Order #{no} is with the shop. It is not confirmed yet.",
        "ta": "ஆர்டர் #{no} கடைக்கு அனுப்பப்பட்டது. இன்னும் உறுதி ஆகவில்லை.",
        "hi": "ऑर्डर #{no} दुकान को भेज दिया है। अभी पक्का नहीं हुआ है।"},
    "total": {"en": "Total: {total}", "ta": "மொத்தம்: {total}", "hi": "कुल: {total}"},
    "partial_total": {
        "en": "Total so far: {total}", "ta": "இதுவரை மொத்தம்: {total}",
        "hi": "अब तक कुल: {total}"},
    "will_check": {
        "en": "shop will check", "ta": "கடையில் பார்த்து சொல்வார்கள்",
        "hi": "दुकान देखकर बताएगी"},
    "short": {
        "en": "not enough stock, shop will check", "ta": "போதுமான ஸ்டாக் இல்லை, கடையில் பார்ப்பார்கள்",
        "hi": "स्टॉक कम है, दुकान देखेगी"},
    "confirmed": {
        "en": "Order #{no} is confirmed.", "ta": "ஆர்டர் #{no} உறுதி செய்யப்பட்டது.",
        "hi": "ऑर्डर #{no} पक्का हो गया है।"},
    "rejected": {
        "en": "Sorry, the shop can't take order #{no}.",
        "ta": "மன்னிக்கவும், ஆர்டர் #{no} கடையால் ஏற்க முடியவில்லை.",
        "hi": "माफ़ कीजिए, दुकान ऑर्डर #{no} नहीं ले सकती।"},
    "cancelled": {
        "en": "The shop has cancelled order #{no}.",
        "ta": "ஆர்டர் #{no} கடையால் ரத்து செய்யப்பட்டது.",
        "hi": "दुकान ने ऑर्डर #{no} रद्द कर दिया है।"},
    "pick": {"en": "Choose", "ta": "தேர்வு செய்க", "hi": "चुनिए"},
    "text_only": {
        "en": "I can't open that here. Please type the part, the bike and how many.",
        "ta": "அதை இங்கே திறக்க முடியவில்லை. "
              "பாகம், வண்டி, எத்தனை என்று எழுதி அனுப்புங்கள்.",
        "hi": "वह यहाँ नहीं खुल रहा। पार्ट, गाड़ी और कितने चाहिए, लिखकर भेजिए।"},
    "not_heard": {
        "en": "I couldn't hear any words in that. Please record it again or type it.",
        "ta": "அதில் பேச்சு கேட்கவில்லை. மீண்டும் பதிவு செய்யுங்கள் அல்லது எழுதி அனுப்புங்கள்.",
        "hi": "उसमें आवाज़ सुनाई नहीं दी। फिर से रिकॉर्ड करें या लिखकर भेजिए।"},
    "not_seen": {
        "en": "I couldn't find a part or a list in that photo. "
              "Please send a clearer one or type it.",
        "ta": "அந்த போட்டோவில் பாகமோ பட்டியலோ தெரியவில்லை. "
              "தெளிவான போட்டோ அல்லது எழுதி அனுப்புங்கள்.",
        "hi": "उस फ़ोटो में पार्ट या लिस्ट नहीं दिखी। साफ़ फ़ोटो या लिखकर भेजिए।"},
    "understood": {"en": 'I read this as: "{text}"', "ta": 'நான் புரிந்துகொண்டது: "{text}"',
                   "hi": 'मैंने यह समझा: "{text}"'},
    "trouble": {
        "en": "Sorry, I couldn't read that message. Please send it again in a few minutes.",
        "ta": "மன்னிக்கவும், அந்த மெசேஜைப் படிக்க முடியவில்லை. "
              "சில நிமிடங்களில் மீண்டும் அனுப்புங்கள்.",
        "hi": "माफ़ कीजिए, वह मैसेज पढ़ा नहीं जा सका। कुछ मिनट बाद फिर भेजिए।"},
    "pay": {
        "en": "Pay {total} here: {link}", "ta": "{total} இங்கே செலுத்தலாம்: {link}",
        "hi": "{total} यहाँ चुकाएँ: {link}"},
    "paid": {
        "en": "We received {total} for order #{no}. Thank you.",
        "ta": "ஆர்டர் #{no}-க்கு {total} கிடைத்தது. நன்றி.",
        "hi": "ऑर्डर #{no} के लिए {total} मिल गए। धन्यवाद।"},
    "paid_part": {
        "en": "We received {total} for order #{no}. {left} is left to pay.",
        "ta": "ஆர்டர் #{no}-க்கு {total} கிடைத்தது. இன்னும் {left} செலுத்த வேண்டும்.",
        "hi": "ऑर्डर #{no} के लिए {total} मिल गए। {left} बाकी है।"},
    "bill": {"en": "Your bill: {link}", "ta": "உங்கள் பில்: {link}", "hi": "आपका बिल: {link}"},
    "discount": {"en": "Discount: -{total}", "ta": "தள்ளுபடி: -{total}", "hi": "छूट: -{total}"},
    "delivery": {"en": "Delivery: {total}", "ta": "டெலிவரி: {total}", "hi": "डिलीवरी: {total}"},
    "on_way": {
        "en": "Your parts for order #{no} are on the way.",
        "ta": "ஆர்டர் #{no} பாகங்கள் வந்துகொண்டிருக்கின்றன.",
        "hi": "ऑर्डर #{no} के पार्ट रास्ते में हैं।"},
    "offer_short": {
        "en": "Order #{no}: we don't have everything right now.",
        "ta": "ஆர்டர் #{no}: இப்போது எல்லாம் ஸ்டாக்கில் இல்லை.",
        "hi": "ऑर्डर #{no}: अभी सब कुछ स्टॉक में नहीं है।"},
    "offer_less": {
        "en": "{name}: you asked for {asked}, we have {qty}.",
        "ta": "{name}: நீங்கள் கேட்டது {asked}, இருப்பது {qty}.",
        "hi": "{name}: आपने {asked} माँगे, अभी {qty} हैं।"},
    "offer_none": {
        "en": "{name}: out of stock.", "ta": "{name}: ஸ்டாக் இல்லை.",
        "hi": "{name}: स्टॉक में नहीं है।"},
    "offer_swap": {
        "en": "{old}: not enough. We can give {new} instead.",
        "ta": "{old}: போதுமான ஸ்டாக் இல்லை. பதிலாக {new} தரலாம்.",
        "hi": "{old}: स्टॉक कम है। उसकी जगह {new} दे सकते हैं।"},
    "offer_have": {
        "en": "We can give you:", "ta": "நாங்கள் தரக்கூடியது:", "hi": "हम यह दे सकते हैं:"},
    "offer_held": {
        "en": "We are keeping these for you for {hours} hours.",
        "ta": "இவற்றை {hours} மணி நேரம் உங்களுக்காக எடுத்து வைத்திருப்போம்.",
        "hi": "ये हम आपके लिए {hours} घंटे रखेंगे।"},
    "offer_ok": {"en": "Is this okay?", "ta": "இது சரியா?", "hi": "क्या यह ठीक है?"},
    "offer_ask_wait": {
        "en": "Do you want to wait until it is back?",
        "ta": "மீண்டும் வரும் வரை காத்திருக்கிறீர்களா?",
        "hi": "क्या आप स्टॉक आने तक रुकेंगे?"},
    # At most 24 letters, which is WhatsApp's limit for a choice. The number says which order.
    "offer_yes": {"en": "Yes, change #{no}", "ta": "சரி, #{no} மாற்றுங்கள்",
                  "hi": "हाँ, #{no} बदल दें"},
    "offer_wait": {"en": "I'll wait, #{no}", "ta": "காத்திருக்கிறேன் #{no}",
                   "hi": "मैं रुकूँगा, #{no}"},
    "offer_cancel": {"en": "Cancel #{no}", "ta": "#{no} ரத்து செய்க", "hi": "#{no} रद्द करें"},
    "offer_waiting": {
        "en": "OK. Order #{no} will wait. The shop will write when the parts are here.",
        "ta": "சரி. ஆர்டர் #{no} காத்திருக்கும். பாகங்கள் வந்ததும் கடையில் சொல்வார்கள்.",
        "hi": "ठीक है। ऑर्डर #{no} रुका रहेगा। पार्ट आने पर दुकान बताएगी।"},
    "offer_closed": {
        "en": "That question about order #{no} is already closed. Write here if you need a change.",
        "ta": "ஆர்டர் #{no} பற்றிய அந்தக் கேள்வி முடிந்துவிட்டது. மாற்றம் வேண்டுமென்றால் எழுதுங்கள்.",
        "hi": "ऑर्डर #{no} का वह सवाल बंद हो चुका है। बदलाव चाहिए तो यहाँ लिखिए।"},
    "shipped": {
        "en": "Your parts for order #{no} have been sent with {carrier}.",
        "ta": "ஆர்டர் #{no} பாகங்கள் {carrier} மூலம் அனுப்பப்பட்டன.",
        "hi": "ऑर्डर #{no} के पार्ट {carrier} से भेज दिए गए हैं।"},
    "tracking": {
        "en": "Tracking number: {number}", "ta": "டிராக்கிங் எண்: {number}",
        "hi": "ट्रैकिंग नंबर: {number}"},
    "delivered": {
        "en": "Your parts for order #{no} were delivered. Write here if anything is wrong.",
        "ta": "ஆர்டர் #{no} பாகங்கள் வந்து சேர்ந்தன. ஏதாவது பிரச்சனை என்றால் இங்கே எழுதுங்கள்.",
        "hi": "ऑर्डर #{no} के पार्ट पहुँच गए हैं। कोई दिक्कत हो तो यहाँ लिखिए।"},
    "ask_address": {
        "en": "Where should we send order #{no}? Add your address here: {link}",
        "ta": "ஆர்டர் #{no} எங்கே அனுப்ப வேண்டும்? உங்கள் முகவரியை இங்கே சேர்க்கவும்: {link}",
        "hi": "ऑर्डर #{no} कहाँ भेजें? अपना पता यहाँ डालिए: {link}"},
    "ready": {
        "en": "Your parts for order #{no} are ready to collect.",
        "ta": "ஆர்டர் #{no} பாகங்கள் தயார். வந்து வாங்கிக்கொள்ளலாம்.",
        "hi": "ऑर्डर #{no} के पार्ट तैयार हैं। आप आकर ले सकते हैं।"},
    "handed_over": {
        "en": "Your parts for order #{no} have been handed over.",
        "ta": "ஆர்டர் #{no} பாகங்கள் கொடுக்கப்பட்டன.",
        "hi": "ऑर्डर #{no} के पार्ट दे दिए गए हैं।"},
    "refund_started": {
        "en": "{total} is being sent back to you. Banks usually take a few working days.",
        "ta": "{total} உங்களுக்குத் திருப்பி அனுப்பப்படுகிறது. வங்கிக்கு சில நாட்கள் ஆகலாம்.",
        "hi": "{total} आपको वापस भेजे जा रहे हैं। बैंक में कुछ दिन लग सकते हैं।"},
    "refunded": {
        "en": "{total} for order #{no} has been returned.",
        "ta": "ஆர்டர் #{no}-க்கான {total} திருப்பித் தரப்பட்டது.",
        "hi": "ऑर्डर #{no} के {total} वापस कर दिए गए हैं।"},
    "cancel_asked": {
        "en": "I've asked the shop to cancel order #{no}. They will write to you here.",
        "ta": "ஆர்டர் #{no}-ஐ ரத்து செய்ய கடையிடம் கேட்டிருக்கிறேன். இங்கே பதில் தருவார்கள்.",
        "hi": "दुकान से ऑर्डर #{no} रद्द करने को कहा है। वे यहीं जवाब देंगे।"},
    "passed_on": {
        "en": "Thanks. I've passed that to the shop.",
        "ta": "நன்றி. அதை கடைக்கு சொல்லிவிட்டேன்.",
        "hi": "धन्यवाद। दुकान को बता दिया है।"},
    "withdrawn": {
        "en": "Order #{no} is cancelled, as you asked.",
        "ta": "நீங்கள் கேட்டபடி ஆர்டர் #{no} ரத்து செய்யப்பட்டது.",
        "hi": "आपके कहने पर ऑर्डर #{no} रद्द कर दिया है।"},
    "change_sent": {
        "en": "I've passed your change for order #{no} to the shop. They will check it.",
        "ta": "ஆர்டர் #{no} மாற்றத்தை கடைக்கு சொல்லிவிட்டேன். அவர்கள் பார்ப்பார்கள்.",
        "hi": "ऑर्डर #{no} का बदलाव दुकान को बता दिया है। वे देख लेंगे।"},
    "no_open_order": {
        "en": "You have no order waiting right now. Send the parts you need to start one.",
        "ta": "இப்போது காத்திருக்கும் ஆர்டர் இல்லை. வேண்டிய பாகங்களை அனுப்புங்கள்.",
        "hi": "अभी कोई ऑर्डर बाकी नहीं है। जो पार्ट चाहिए, लिखकर भेजिए।"},
    "price": {
        "en": "{name}: {price} per {unit}, {stock}.", "ta": "{name}: {price}, {stock}.",
        "hi": "{name}: {price}, {stock}।"},
    "in_stock": {"en": "in stock", "ta": "ஸ்டாக் உள்ளது", "hi": "स्टॉक में है"},
    "out_of_stock": {"en": "out of stock", "ta": "ஸ்டாக் இல்லை", "hi": "स्टॉक में नहीं है"},
    "price_unsure": {
        "en": "Send the part name with your bike model and I'll check the price.",
        "ta": "பாகத்தின் பெயரையும் வண்டி மாடலையும் அனுப்புங்கள், விலை பார்க்கிறேன்.",
        "hi": "पार्ट का नाम और गाड़ी का मॉडल भेजिए, मैं दाम देखता हूँ।"},
    "waiting": {
        "en": "Order #{no} is waiting for the shop to approve it.",
        "ta": "ஆர்டர் #{no} கடையின் ஒப்புதலுக்கு காத்திருக்கிறது.",
        "hi": "ऑर्डर #{no} दुकान की मंज़ूरी का इंतज़ार कर रहा है।"},
}


def say(key: str, language: str, **values) -> str:
    return T[key][language].format(**values)


def order_lines(order: dict, language: str) -> str:
    rows = []
    for line in order["lines"]:
        name = line["part_name"] or line["raw_text"]
        if line["part_id"] and line["qty"] and line["stock_ok"]:
            rows.append(f"{line['qty']} x {name}: {rupees(line['line_total_paise'])}")
        else:
            count = f"{line['qty']} x " if line["qty"] else ""
            reason = "short" if line["part_id"] and line["qty"] else "will_check"
            rows.append(f"{count}{name}: {say(reason, language)}")
    return "\n".join(rows)


def order_sent(order: dict, language: str) -> str:
    complete = all(x["part_id"] and x["qty"] and x["stock_ok"] for x in order["lines"])
    text = f"{order_lines(order, language)}\n"
    known = sum(x["line_total_paise"] for x in order["lines"]
                if x["part_id"] and x["qty"] and x["stock_ok"])
    if complete:
        text += "".join(say(key, language, total=rupees(order[f"{key}_paise"])) + "\n"
                        for key in ("discount", "delivery") if order[f"{key}_paise"])
        known = order["total_paise"]
    if known:
        text += say("total" if complete else "partial_total", language, total=rupees(known)) + "\n"
    return text + "\n" + say("sent", language, no=order["order_no"])


def order_confirmed(order: dict, language: str, link: str | None = None) -> str:
    total = rupees(order["total_paise"])
    pay = [say("pay", language, total=total, link=link)] if link else []
    return "\n".join([say("confirmed", language, no=order["order_no"]),
                      order_lines(order, language),
                      *(say(key, language, total=rupees(order[f"{key}_paise"]))
                        for key in ("discount", "delivery") if order[f"{key}_paise"]),
                      say("total", language, total=total), *pay])
