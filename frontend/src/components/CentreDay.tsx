// The centre's daily rhythm, the same for every senior (spec defaults: check-in window, meal cut-offs and deliveries).
const DAY: [string, string][] = [
  ["07:00 to 10:00", "Check in: tap I'm OK"],
  ["10:30", "Lunch orders close"],
  ["12:00 to 13:00", "Lunch is delivered"],
  ["15:30", "Dinner orders close"],
  ["18:00 to 19:00", "Dinner is delivered"],
];

export default function CentreDay() {
  return (
    <section className="panel side-panel" aria-labelledby="centre-day">
      <h2 id="centre-day">Every day at the centre</h2>
      <dl className="schedule">
        {DAY.map(([time, what]) => (
          <div key={time} className="schedule-row">
            <dt>{time}</dt>
            <dd>{what}</dd>
          </div>
        ))}
      </dl>
      <p className="side-note">No check-in by 10:00? We ask your family first, and a volunteer visits if they cannot reach you</p>
    </section>
  );
}
