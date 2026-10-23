import registryFixture from "../fixtures/registry.json";
import observation58722 from "../fixtures/observations/58722.json";
import observationF9236 from "../fixtures/observations/F9236.json";
import observationF9272 from "../fixtures/observations/F9272.json";
import observationF9271 from "../fixtures/observations/F9271.json";
import observationF9290 from "../fixtures/observations/F9290.json";
import observationF9265 from "../fixtures/observations/F9265.json";
import observationF9273 from "../fixtures/observations/F9273.json";
import forecast79Hourly from "../fixtures/forecasts/79-hourly.json";
import forecast79Daily from "../fixtures/forecasts/79-daily.json";
import forecast79TwelveHour from "../fixtures/forecasts/79-twelve-hour.json";
import forecast77Hourly from "../fixtures/forecasts/77-hourly.json";
import forecast77Daily from "../fixtures/forecasts/77-daily.json";
import forecast77TwelveHour from "../fixtures/forecasts/77-twelve-hour.json";
import forecast76Hourly from "../fixtures/forecasts/76-hourly.json";
import forecast76Daily from "../fixtures/forecasts/76-daily.json";
import forecast76TwelveHour from "../fixtures/forecasts/76-twelve-hour.json";
import forecast75Hourly from "../fixtures/forecasts/75-hourly.json";
import forecast75Daily from "../fixtures/forecasts/75-daily.json";
import forecast75TwelveHour from "../fixtures/forecasts/75-twelve-hour.json";
import forecast74Hourly from "../fixtures/forecasts/74-hourly.json";
import forecast74Daily from "../fixtures/forecasts/74-daily.json";
import forecast74TwelveHour from "../fixtures/forecasts/74-twelve-hour.json";
import forecast73Hourly from "../fixtures/forecasts/73-hourly.json";
import forecast73Daily from "../fixtures/forecasts/73-daily.json";
import forecast73TwelveHour from "../fixtures/forecasts/73-twelve-hour.json";
import forecast62Hourly from "../fixtures/forecasts/62-hourly.json";
import forecast62Daily from "../fixtures/forecasts/62-daily.json";
import forecast62TwelveHour from "../fixtures/forecasts/62-twelve-hour.json";
import forecast59Hourly from "../fixtures/forecasts/59-hourly.json";
import forecast59Daily from "../fixtures/forecasts/59-daily.json";
import forecast59TwelveHour from "../fixtures/forecasts/59-twelve-hour.json";
import fixedContent from "../fixtures/content/fixed-content.json";
import indexProducts from "../fixtures/content/index-products.json";

export const approvedFixtures = {
  registry: registryFixture,
  observations: {
  "58722": observation58722,
  "F9236": observationF9236,
  "F9272": observationF9272,
  "F9271": observationF9271,
  "F9290": observationF9290,
  "F9265": observationF9265,
  "F9273": observationF9273,
  },
  forecasts: {
  "79": {
    "hourly": forecast79Hourly,
    "daily": forecast79Daily,
    "twelve-hour": forecast79TwelveHour,
  },
  "77": {
    "hourly": forecast77Hourly,
    "daily": forecast77Daily,
    "twelve-hour": forecast77TwelveHour,
  },
  "76": {
    "hourly": forecast76Hourly,
    "daily": forecast76Daily,
    "twelve-hour": forecast76TwelveHour,
  },
  "75": {
    "hourly": forecast75Hourly,
    "daily": forecast75Daily,
    "twelve-hour": forecast75TwelveHour,
  },
  "74": {
    "hourly": forecast74Hourly,
    "daily": forecast74Daily,
    "twelve-hour": forecast74TwelveHour,
  },
  "73": {
    "hourly": forecast73Hourly,
    "daily": forecast73Daily,
    "twelve-hour": forecast73TwelveHour,
  },
  "62": {
    "hourly": forecast62Hourly,
    "daily": forecast62Daily,
    "twelve-hour": forecast62TwelveHour,
  },
  "59": {
    "hourly": forecast59Hourly,
    "daily": forecast59Daily,
    "twelve-hour": forecast59TwelveHour,
  },
  },
  fixedContent,
  indexProducts,
};
