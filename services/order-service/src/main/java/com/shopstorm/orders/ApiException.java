package com.shopstorm.orders;

/** An error with the HTTP status that should be returned to the caller. */
class ApiException extends RuntimeException {
    final int status;

    ApiException(int status, String message) {
        super(message);
        this.status = status;
    }
}
