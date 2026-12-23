package com.shopstorm.orders;

import java.util.List;

record Line(int productId, String name, int quantity, long priceCents) {
    static long total(List<Line> lines) {
        return lines.stream().mapToLong(l -> Math.multiplyExact(l.priceCents, (long) l.quantity)).sum();
    }
}
