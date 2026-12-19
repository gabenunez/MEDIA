package com.media.app

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ConnectionFailurePolicyTest {
    @Test
    fun treatsRestartAndGatewayStatusesAsUnavailable() {
        assertTrue(ConnectionFailurePolicy.isServerUnavailable(404))
        assertTrue(ConnectionFailurePolicy.isServerUnavailable(408))
        assertTrue(ConnectionFailurePolicy.isServerUnavailable(500))
        assertTrue(ConnectionFailurePolicy.isServerUnavailable(502))
        assertTrue(ConnectionFailurePolicy.isServerUnavailable(503))
        assertTrue(ConnectionFailurePolicy.isServerUnavailable(504))
    }

    @Test
    fun leavesNormalApplicationResponsesAlone() {
        assertFalse(ConnectionFailurePolicy.isServerUnavailable(200))
        assertFalse(ConnectionFailurePolicy.isServerUnavailable(204))
        assertFalse(ConnectionFailurePolicy.isServerUnavailable(400))
        assertFalse(ConnectionFailurePolicy.isServerUnavailable(401))
        assertFalse(ConnectionFailurePolicy.isServerUnavailable(403))
    }
}
