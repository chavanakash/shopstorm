package com.shopstorm.orders;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

import java.util.List;
import org.junit.jupiter.api.Test;

class LineTest {
    @Test
    void totalsPriceTimesQuantity() {
        assertEquals(3500, Line.total(List.of(new Line(1, "A", 2, 1000), new Line(2, "B", 1, 1500))));
    }

    @Test
    void overflowFailsInsteadOfWrapping() {
        assertThrows(ArithmeticException.class, () -> Line.total(List.of(new Line(1, "A", 2, Long.MAX_VALUE))));
    }
}
