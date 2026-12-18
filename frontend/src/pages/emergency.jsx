import React, { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";

const CONTACTS_KEY = "jyotirmitra_emergency_contacts";

function readContacts() {
  try {
    const value = JSON.parse(localStorage.getItem(CONTACTS_KEY) || "[]");
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}

export default function Emergency() {
  const routeLocation = useLocation();
  const emergencyRunRef = useRef(false);
  const emergencyActivated = Boolean(routeLocation.state?.emergencyActivated);
  const [contacts, setContacts] = useState(readContacts);
  const [contactName, setContactName] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [locationStatus, setLocationStatus] = useState("Location has not been requested.");
  const [locationUrl, setLocationUrl] = useState("");
  const [notice, setNotice] = useState("");
  const [showContactForm, setShowContactForm] = useState(false);
  const [emergencyMode, setEmergencyMode] = useState(false);
  const [emergencyProgress, setEmergencyProgress] = useState("");

  useEffect(() => {
    localStorage.setItem(CONTACTS_KEY, JSON.stringify(contacts));
  }, [contacts]);

  // A voice-triggered Home navigation activates this page automatically.
  // It speaks the status and requests GPS, but does not falsely claim that contacts were alerted.
  useEffect(() => {
    if (!emergencyActivated || emergencyRunRef.current) return;
    emergencyRunRef.current = true;
    setEmergencyMode(true);
    setEmergencyProgress("Emergency mode activated. Retrieving your current location…");
    const contactCount = contacts.length;
    const openingMessage = contactCount
      ? `Emergency mode is now active. I found ${contactCount} saved trusted ${contactCount === 1 ? "contact" : "contacts"}. I am retrieving your current location. Please listen for the next update.`
      : "Emergency mode is now active. No trusted contacts are saved on this device. I am retrieving your current location. If you are in immediate danger, call 112.";
    speak(openingMessage);
    const timer = window.setTimeout(() => requestLocation({ emergency: true }), 900);
    return () => window.clearTimeout(timer);
  }, [emergencyActivated]);

  const speak = (message) => {
    if (!("speechSynthesis" in window)) {
      setNotice(message);
      return;
    }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(message);
    utterance.lang = "en-IN";
    utterance.rate = 0.9;
    window.speechSynthesis.speak(utterance);
    setNotice(message);
  };

  const requestLocation = ({ emergency = false } = {}) => {
    if (!navigator.geolocation) {
      setLocationStatus("Location services are not supported by this browser.");
      return;
    }
    setLocationStatus("Requesting your location permission…");
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const { latitude, longitude, accuracy } = position.coords;
        const url = `https://www.google.com/maps?q=${latitude},${longitude}`;
        setLocationUrl(url);
        setLocationStatus(`Location found. Approximate accuracy: ${Math.round(accuracy)} metres.`);
        if (emergency) {
          setEmergencyProgress("Location retrieved. Contact notification is not yet sent.");
          speak("Your current location has been retrieved. Important: your emergency contacts have not been notified yet. This browser version cannot send an emergency message automatically. Use the available contact or emergency call options now.");
        } else {
          speak("Your location has been retrieved. You can now share the map link with a trusted contact.");
        }
      },
      (error) => {
        const message = error.code === 1
          ? "Location permission was denied. Allow location access in your browser settings."
          : "Unable to retrieve your location. Please try again or check your device location settings.";
        setLocationStatus(message);
        if (emergency) {
          setEmergencyProgress("Location could not be retrieved. No contact notification was sent.");
          speak(`${message} No emergency contact has been notified. Please use the Call 112 or trusted contact option now.`);
        } else {
          speak(message);
        }
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 }
    );
  };

  const shareLocation = async () => {
    if (!locationUrl) {
      requestLocation();
      return;
    }
    const shareData = {
      title: "My location - JyotirMitra AI",
      text: "I may need assistance. This is my current location:",
      url: locationUrl,
    };
    try {
      if (navigator.share) {
        await navigator.share(shareData);
        setNotice("Location sharing opened.");
      } else if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(`${shareData.text} ${locationUrl}`);
        setNotice("Location link copied. You can paste it into a message.");
      } else {
        setNotice("Copy this location link: " + locationUrl);
      }
    } catch (error) {
      if (error.name !== "AbortError") setNotice("Could not open the share option. You can copy the map link below.");
    }
  };

  const addContact = (event) => {
    event.preventDefault();
    const name = contactName.trim();
    const phone = contactPhone.trim();
    if (!name || !phone) {
      setNotice("Enter both a contact name and phone number.");
      return;
    }
    if (contacts.length >= 3) {
      setNotice("You can save up to three trusted contacts.");
      return;
    }
    setContacts((current) => [...current, { id: `${Date.now()}`, name, phone }]);
    setContactName("");
    setContactPhone("");
    setShowContactForm(false);
    setNotice(`${name} has been added as a trusted contact on this device.`);
    speak(`${name} has been added as your trusted contact.`);
  };

  const removeContact = (id) => {
    setContacts((current) => current.filter((contact) => contact.id !== id));
    setNotice("Trusted contact removed.");
  };

  return (
    <main className="jm-emergency min-h-[calc(100vh-80px)] overflow-hidden bg-[#F7F3ED] px-4 py-2.5 text-[#30223E] sm:px-6 lg:px-8">
      <style>{`
        @keyframes jm-pulse-ring { 0% { transform: scale(.82); opacity:.65 } 100% { transform:scale(1.55); opacity:0 } }
        @keyframes jm-float { 0%,100% { transform:translateY(0) } 50% { transform:translateY(-5px) } }
        @keyframes jm-shimmer { 0% { background-position:0% 50% } 100% { background-position:200% 50% } }
        .jm-sos-ring { position:absolute; inset:-10px; border:1px solid rgba(168,61,80,.34); border-radius:9999px; animation:jm-pulse-ring 2.2s ease-out infinite; pointer-events:none }
        .jm-sos-ring:nth-child(2) { animation-delay:1.1s }
        .jm-float { animation:jm-float 4s ease-in-out infinite }
        .jm-sos-gradient { background-size:200% 200%; animation:jm-shimmer 7s linear infinite }
        @media(prefers-reduced-motion:reduce){.jm-emergency *, .jm-emergency *:before, .jm-emergency *:after{animation:none!important;transition:none!important;scroll-behavior:auto!important}}
      `}</style>

      <div className="mx-auto flex w-full max-w-6xl flex-col gap-2.5">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-[11px] font-extrabold uppercase tracking-[0.2em] text-[#A83D50]">Help is one step away</p>
            <h1 className="mt-0.5 text-xl font-extrabold tracking-tight sm:text-2xl">Emergency Assistance</h1>
            <p className="mt-0.5 text-xs text-[#716779]">Quick, accessible ways to reach help when you need it.</p>
          </div>
          <button onClick={() => speak("You are on the Emergency Assistance page. You can call India's emergency number 112, call a trusted contact, or share your location.")} className="rounded-xl border border-[#E7DDE8] bg-white px-3 py-2 text-xs font-bold text-[#51445D] shadow-sm hover:bg-[#FBF8FC]">
            🔊 Hear options
          </button>
        </header>

        {emergencyMode && (
          <section className="rounded-2xl border-2 border-[#A83D50]/30 bg-[#FCEBED] px-4 py-3 shadow-sm" role="alert" aria-live="assertive">
            <p className="text-sm font-extrabold text-[#8E344B]">🆘 Emergency mode activated from your voice command</p>
            <p className="mt-1 text-xs leading-5 text-[#65424D]">{emergencyProgress}</p>
          </section>
        )}

        <section className="relative flex flex-wrap items-center justify-between gap-3 overflow-hidden rounded-2xl border-2 border-[#187F78]/25 bg-gradient-to-r from-[#E4F0E9] via-[#F0EAF3] to-[#FCEBED] px-4 py-3 shadow-[0_5px_18px_rgba(24,127,120,.10)]">
          <div className="pointer-events-none absolute -right-5 -top-10 h-28 w-28 rounded-full border border-[#187F78]/15" />
          <div className="relative flex min-w-0 items-center gap-3">
            <span className="jm-float flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-xl shadow-sm" aria-hidden="true">🎙️</span>
            <div className="min-w-0">
              <p className="text-sm font-extrabold text-[#30223E]">Need help understanding your options?</p>
              <p className="text-[11px] text-[#655B6D]">Tap the button and JyotirMitra will read the emergency options aloud.</p>
            </div>
          </div>
          <button onClick={() => speak("You can call 112 for emergency assistance, call one of your saved trusted contacts, or retrieve and share your location. If you are in immediate danger, call 112 now. Tap Call 112 to open your phone app.")} className="jm-sos-gradient relative inline-flex shrink-0 items-center gap-2 rounded-xl bg-gradient-to-r from-[#187F78] via-[#236D75] to-[#51405F] px-5 py-2.5 text-xs font-extrabold text-white shadow-md transition hover:-translate-y-0.5 hover:shadow-lg focus:outline-none focus:ring-4 focus:ring-[#187F78]/20">
            🔊 Click me
          </button>
        </section>

        <section className="relative overflow-hidden rounded-[26px] bg-gradient-to-br from-[#3A263F] via-[#573247] to-[#A83D50] p-4 text-white shadow-[0_12px_30px_rgba(75,38,59,.16)] sm:p-5">
          <div className="pointer-events-none absolute -right-12 -top-20 h-64 w-64 rounded-full border border-white/10" />
          <div className="pointer-events-none absolute -right-2 -top-10 h-48 w-48 rounded-full border border-white/10" />
          <div className="relative grid items-center gap-3 md:grid-cols-[1fr_auto]">
            <div className="max-w-xl">
              <div className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-white/85">
                <span className="h-2 w-2 rounded-full bg-[#F5C5B8]" /> Emergency support
              </div>
              <h2 className="mt-2 text-xl font-extrabold leading-tight sm:text-2xl">Need immediate help?</h2>
              <p className="mt-1.5 max-w-lg text-xs leading-5 text-white/75">Call India's emergency response number or contact someone you trust. JyotirMitra will keep the next steps clear and accessible.</p>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <a href="tel:112" onClick={() => setNotice("Opening your phone app to call 112. Confirm the call on your device.")} className="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2.5 text-sm font-extrabold text-[#8E344B] shadow-lg transition hover:-translate-y-0.5 hover:bg-[#FFF5F5] focus:outline-none focus:ring-4 focus:ring-white/30">
                  <span aria-hidden="true">☎</span> Call 112
                </a>
                <button onClick={() => speak("India's emergency response number is 112. Press the Call 112 button to open your phone app. If you are in immediate danger, contact emergency services now.")} className="rounded-xl border border-white/30 bg-white/10 px-3 py-2.5 text-xs font-bold text-white transition hover:bg-white/20">
                  Hear emergency instructions
                </button>
              </div>
              <p className="mt-2 text-[10px] leading-4 text-white/65">The call is placed through your device's phone app. JyotirMitra does not automatically contact emergency services.</p>
            </div>
            <div className="jm-float mx-auto flex h-24 w-24 items-center justify-center sm:h-28 sm:w-28" aria-hidden="true">
              <div className="relative flex h-20 w-20 items-center justify-center rounded-full border border-white/25 bg-white/10 shadow-[0_0_40px_rgba(255,255,255,.12)] sm:h-24 sm:w-24">
                <span className="jm-sos-ring" />
                <span className="jm-sos-ring" />
                <span className="text-5xl">🆘</span>
              </div>
            </div>
          </div>
        </section>

        <div className="grid gap-2.5 lg:grid-cols-2">
          <section className="rounded-3xl border border-[#E9E0E9] bg-white p-3 shadow-[0_6px_18px_rgba(48,34,62,.045)] sm:p-4" aria-labelledby="trusted-heading">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#FCEBED] text-lg" aria-hidden="true">♡</span>
                  <h2 id="trusted-heading" className="text-lg font-extrabold">Trusted contacts</h2>
                </div>
                <p className="mt-1 text-[11px] leading-4 text-[#807587]">Save up to three people you can call quickly.</p>
              </div>
              <button onClick={() => setShowContactForm((value) => !value)} className="shrink-0 rounded-xl bg-[#F7EEF1] px-3 py-2 text-xs font-bold text-[#A83D50] hover:bg-[#F5E2E7]">
                {showContactForm ? "Close" : "+ Add contact"}
              </button>
            </div>

            {showContactForm && (
              <form onSubmit={addContact} className="mt-3 grid gap-2 rounded-2xl bg-[#FCF8FA] p-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
                <label className="text-xs font-semibold text-[#655B6D]">Contact name
                  <input value={contactName} onChange={(event) => setContactName(event.target.value)} placeholder="e.g. Parent" className="mt-1 w-full rounded-lg border border-[#E4D9E1] bg-white px-3 py-2.5 text-sm outline-none focus:border-[#A83D50]" />
                </label>
                <label className="text-xs font-semibold text-[#655B6D]">Phone number
                  <input value={contactPhone} onChange={(event) => setContactPhone(event.target.value)} type="tel" placeholder="Enter phone number" className="mt-1 w-full rounded-lg border border-[#E4D9E1] bg-white px-3 py-2.5 text-sm outline-none focus:border-[#A83D50]" />
                </label>
                <button type="submit" className="rounded-lg bg-[#A83D50] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#913448]">Save</button>
              </form>
            )}

            <div className="mt-2 space-y-1.5">
              {contacts.length ? contacts.map((contact) => (
                <div key={contact.id} className="flex items-center gap-3 rounded-2xl border border-[#F0E8ED] bg-[#FFFCFD] px-3 py-2.5">
                  <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#F7E9ED] text-sm font-extrabold text-[#A83D50]" aria-hidden="true">{contact.name.slice(0, 1).toUpperCase()}</span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-bold">{contact.name}</p>
                    <p className="text-xs text-[#807587]">{contact.phone}</p>
                  </div>
                  <a href={`tel:${contact.phone.replace(/[^\d+]/g, "")}`} onClick={() => setNotice(`Opening your phone app to call ${contact.name}.`)} className="rounded-lg bg-[#EAF4F0] px-3 py-2 text-xs font-bold text-[#187F78] hover:bg-[#DDEFE7]">Call</a>
                  <button onClick={() => removeContact(contact.id)} className="rounded-lg px-2 py-2 text-sm font-bold text-[#A83D50] hover:bg-[#FFF0F1]" aria-label={`Remove ${contact.name}`}>×</button>
                </div>
              )) : (
                <div className="rounded-2xl border border-dashed border-[#E5D7E0] bg-[#FCF9FB] px-3 py-3 text-center">
                  <p className="text-sm font-bold">No trusted contacts added</p>
                  <p className="mt-1 text-xs text-[#807587]">Add someone you trust so their number is easy to reach.</p>
                </div>
              )}
            </div>
            <p className="mt-2 text-[10px] leading-4 text-[#938896]">Contacts are stored locally in this browser. This page does not send messages automatically.</p>
          </section>

          <section className="rounded-3xl border border-[#E9E0E9] bg-white p-3 shadow-[0_6px_18px_rgba(48,34,62,.045)] sm:p-4" aria-labelledby="location-heading">
            <div className="flex items-center gap-2">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#EAF1F5] text-lg" aria-hidden="true">⌖</span>
              <h2 id="location-heading" className="text-lg font-extrabold">Share my location</h2>
            </div>
            <p className="mt-1 text-[11px] leading-4 text-[#807587]">Retrieve your location only when you choose to. You can then share its map link with a trusted person.</p>
            <div className="mt-2 rounded-2xl bg-[#F5F8FA] p-2.5">
              <div className="flex items-center gap-2">
                <span className={`h-2.5 w-2.5 rounded-full ${locationUrl ? "bg-[#187F78]" : "bg-[#C5B9C8]"}`} />
                <p className="text-xs font-semibold text-[#655B6D]" aria-live="polite">{locationStatus}</p>
              </div>
              {locationUrl && <a href={locationUrl} target="_blank" rel="noreferrer" className="mt-2 block break-all text-xs font-semibold text-[#187F78] underline">Open location in Maps</a>}
            </div>
            <div className="mt-2 flex flex-wrap gap-2">
              <button onClick={requestLocation} className="rounded-xl bg-[#30223E] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#463452]">Get my location</button>
              <button onClick={shareLocation} className="rounded-xl border border-[#D8E6E2] bg-[#F0F8F5] px-4 py-2.5 text-xs font-bold text-[#187F78] hover:bg-[#E4F2EC]">Share location</button>
            </div>
            <p className="mt-2 text-[10px] leading-4 text-[#938896]">Your browser will ask permission. Location is not shared automatically or stored by this page.</p>
          </section>
        </div>

        <footer className="flex flex-wrap items-center justify-between gap-1 px-1 text-[9px] leading-3 text-[#8A7F90]">
          <p>For immediate danger in India, call 112. Do not rely on this app as your only way to get help.</p>
          <p role="status" aria-live="polite">{notice}</p>
        </footer>
      </div>
    </main>
  );
}
