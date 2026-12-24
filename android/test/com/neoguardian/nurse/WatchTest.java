package com.neoguardian.nurse;

import com.neoguardian.nurse.Watch.Tell;

public class WatchTest {
    static int failed = 0;

    static void is(String what, Object got, Object want) {
        boolean ok = got.equals(want);
        if (!ok) failed++;
        System.out.println((ok ? "ok    " : "FAIL  ") + what + (ok ? "" : ": got " + got + ", wanted " + want));
    }

    public static void main(String[] a) {
        Watch w = new Watch(0);
        is("waiting for the first clip", w.answer(1000, true, 1, 0, "", 0, true), Tell.NOTHING);
        is("urgent cry", w.answer(5000, false, 1, 1, "RED", 3, true), Tell.URGENT);
        is("same clip does not alert twice", w.answer(9000, false, 1, 1, "RED", 7, true), Tell.NOTHING);
        is("next clip still urgent alerts again", w.answer(65000, false, 1, 2, "RED", 3, true), Tell.URGENT);
        is("resolved clears the alert", w.answer(69000, false, 1, 2, "CALM", 7, true), Tell.ALL_CALM);
        is("not urgent without times asks", w.answer(130000, false, 1, 3, "YELLOW", 3, true), Tell.ASK_TIMES);
        is("same clip turning urgent alerts", w.answer(134000, false, 1, 3, "RED", 7, true), Tell.URGENT);
        is("not urgent with times", w.answer(190000, false, 1, 4, "YELLOW", 3, false), Tell.NOT_URGENT);
        is("old clip is ignored", w.answer(300000, false, 1, 5, "RED", 100, false), Tell.NOTHING);

        is("one missed answer is fine", w.noAnswer(310000), Tell.NOTHING);
        is("45 seconds is the limit", w.noAnswer(345000), Tell.NOTHING);
        is("then the nurse is warned", w.noAnswer(345001), Tell.LOST_PICO);
        is("warned once", w.noAnswer(349000), Tell.NOTHING);
        is("not working", w.working(), false);
        is("back, but the laptop is gone", w.answer(353000, false, 61, 6, "RED", 3, false), Tell.LOST_LAPTOP);
        is("laptop warning only once", w.answer(357000, false, 65, 6, "RED", 7, false), Tell.NOTHING);
        is("laptop back: the cry is reported", w.answer(361000, false, 1, 6, "RED", 11, false), Tell.URGENT);
        is("working again", w.working(), true);
        is("a second loss warns again", w.noAnswer(500000), Tell.LOST_PICO);
        System.exit(failed == 0 ? 0 : 1);
    }
}
