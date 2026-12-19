package com.media.app

/** Classify main-frame HTTP responses that should show the TV reconnect state. */
internal object ConnectionFailurePolicy {
    fun isServerUnavailable(statusCode: Int): Boolean {
        return statusCode == 404 ||
            statusCode == 408 ||
            statusCode in 500..599
    }
}
