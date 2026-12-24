package com.neoguardian.nurse;

/** Decides what the nurse should be told. It has no Android code, so it can be tested on a computer. */
class Watch {
    enum Tell { NOTHING, ALL_CALM, URGENT, ASK_TIMES, NOT_URGENT, LOST_PICO, LOST_LAPTOP }

    static final long LOST_AFTER_MS = 45000;
    private static final double LAPTOP_LOST_S = 60, TOO_OLD_S = 90;

    private long lastGood;
    private Tell lost;
    private String lastCry = "";

    Watch(long now) { lastGood = now; }

    /** True while the incubator and the AI both work. */
    boolean working() { return lost == null; }

    /** The Pico did not answer. */
    Tell noAnswer(long now) { return now - lastGood > LOST_AFTER_MS ? lose(Tell.LOST_PICO) : Tell.NOTHING; }

    /** The Pico answered with its newest result. */
    Tell answer(long now, boolean waiting, double laptopAgeS, long id, String level, double ageS, boolean timesMissing) {
        lastGood = now;
        if (laptopAgeS > LAPTOP_LOST_S) return lose(Tell.LOST_LAPTOP);
        lost = null;
        if (waiting) return Tell.NOTHING;
        if (level.equals("CALM")) { lastCry = ""; return Tell.ALL_CALM; }
        String cry = id + level;
        if (cry.equals(lastCry) || ageS > TOO_OLD_S) return Tell.NOTHING;      // one alert for each new recording
        lastCry = cry;
        return level.equals("RED") ? Tell.URGENT : timesMissing ? Tell.ASK_TIMES : Tell.NOT_URGENT;
    }

    /** One warning for each problem, not one every few seconds. */
    private Tell lose(Tell what) {
        if (lost == what) return Tell.NOTHING;
        lost = what;
        return what;
    }
}
