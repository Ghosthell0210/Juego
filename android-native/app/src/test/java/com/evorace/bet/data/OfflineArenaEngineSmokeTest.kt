package com.evorace.bet.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class OfflineArenaEngineSmokeTest {
    @Test
    fun `engine instantiates on JVM with InMemoryOfflineArenaStore and handles deterministic bet and bonus flow`() {
        val store = InMemoryOfflineArenaStore(initialInts = mapOf("credits" to 150))
        val engine = OfflineArenaEngine(store)

        assertEquals(150, engine.getCredits())

        val bonusMsg = engine.claimBonus()
        assertTrue(bonusMsg.contains("1000"))
        assertEquals(1000, engine.getCredits())
        assertEquals(1000, store.getInt("credits", -1))

        val betErr = engine.placeBet(teamIdx = 0, amount = 250)
        assertNull(betErr)
        assertEquals(750, engine.getCredits())
        assertEquals(750, store.getInt("credits", -1))

        val lobbyState = engine.buildRoomState()
        assertEquals("OFFLINE", lobbyState.roomCode)
        assertEquals("LOBBY", lobbyState.phase)
        assertEquals(250, lobbyState.carPools[0])
        assertEquals(1, lobbyState.bets.size)

        engine.cancelBet()
        assertEquals(1000, engine.getCredits())
        assertEquals(1000, store.getInt("credits", -1))
        assertTrue(engine.buildRoomState().bets.isEmpty())
    }

    @Test
    fun `switching to demolition mode updates teamCount, objectives, frame, and telemetry deterministically`() {
        val store = InMemoryOfflineArenaStore()
        val engine = OfflineArenaEngine(store)

        engine.setMatchMode("demolition")

        assertEquals("demolition", engine.getMatchMode())
        assertEquals(2, store.getInt("team_count", -1))

        val room = engine.buildRoomState()
        assertEquals(2, room.teamCount)
        assertEquals("demolition", room.objectives?.mode)
        assertNotNull(room.objectives?.bomb)
        assertEquals(2, room.objectives?.bomb?.sites?.size)
        assertEquals("bunker", room.arenaMap?.key)

        val frame = engine.buildLiveFrame()
        assertEquals(10, frame.soldiers.size)
        assertTrue(frame.destroyedObstacleIds.isEmpty())

        val telemetry = engine.getAiTelemetryOverlay()
        assertEquals(20, telemetry.cols)
        assertEquals(13, telemetry.rows)
        assertEquals(2, telemetry.blackboards.size)
        assertTrue(telemetry.blackboards.all { it.focusTargetId == -1 && it.contactCount == 0 })
    }
}
