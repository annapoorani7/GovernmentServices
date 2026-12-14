import { useRef, useState } from "react";
import { LIFE_EVENTS } from "../data/lifeEvents.js";
import { getServices } from "../api/api.js";
import ServiceCard from "../components/services/ServiceCard.jsx";
import Loading from "../components/common/Loading.jsx";
import LifeEventIcon from "../components/common/LifeEventIcon.jsx";
import { useLanguage } from "../i18n/LanguageContext.jsx";

export default function LifeEvents() {
  const { t } = useLanguage();
  const [active, setActive] = useState(null);
  const [results, setResults] = useState([]);
  const [requestState, setRequestState] = useState("idle");
  const requestId = useRef(0);

  const openEvent = async (event) => {
    const currentRequestId = ++requestId.current;
    setActive(event.id);
    setResults([]);
    setRequestState("loading");
    try {
      const res = await getServices({ search: event.tags.join(" "), limit: 8 });
      if (currentRequestId !== requestId.current) return;
      if (res?.success !== true || !Array.isArray(res.data)) {
        setRequestState("unexpected");
        return;
      }

      setResults(res.data);
      setRequestState(res.data.length === 0 ? "empty" : "success");
    } catch {
      if (currentRequestId === requestId.current) {
        setRequestState("error");
      }
    }
  };

  const activeEvent = LIFE_EVENTS.find((e) => e.id === active);
  const retry = () => activeEvent && openEvent(activeEvent);

  return (
    <div className="life-page">
      <header className="life-header">
        <h1>{t("life.title")}</h1>
        <p>{t("life.subtitle")}</p>
      </header>

      <div className="life-grid">
        {LIFE_EVENTS.map((event) => (
          <button
            key={event.id}
            type="button"
            className={active === event.id ? "life-card life-card--active" : "life-card"}
            onClick={() => openEvent(event)}
            aria-pressed={active === event.id}
          >
            <span className="life-icon" aria-hidden="true">
              <LifeEventIcon eventId={event.id} />
            </span>
            <span className="life-label">{t(event.tKey)}</span>
          </button>
        ))}
      </div>

      {active && (
        <section className="life-results" aria-live="polite">
          <div className="life-results-head">
            <h2>
              <span className="results-icon" aria-hidden="true">
                <LifeEventIcon eventId={activeEvent?.id} />
              </span>
              {t(activeEvent?.tKey)}
            </h2>
            <p className="quiz-disclaimer">{t("life.resultsNote")}</p>
          </div>
          {requestState === "loading" ? (
            <Loading count={4} />
          ) : requestState === "success" ? (
            <div className="grid">
              {results.map((s) => <ServiceCard key={s._id} service={s} />)}
            </div>
          ) : requestState === "empty" ? (
            <div className="empty"><h3>{t("quiz.noResults")}</h3></div>
          ) : requestState === "error" ? (
            <div className="empty" role="alert">
              <h3>Unable to load services. Please try again.</h3>
              <button type="button" className="quiz-restart" onClick={retry}>Try again</button>
            </div>
          ) : requestState === "unexpected" ? (
            <div className="empty" role="alert">
              <h3>Received an unexpected response while loading services.</h3>
              <button type="button" className="quiz-restart" onClick={retry}>Try again</button>
            </div>
          ) : (
            null
          )}
        </section>
      )}
    </div>
  );
}
