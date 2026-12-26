package com.media.app

import java.io.IOException
import java.io.InterruptedIOException
import java.util.concurrent.RejectedExecutionException
import java.util.concurrent.SynchronousQueue
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.TimeUnit

/**
 * One adjacent byte range may be read in parallel with the current range.
 * Publish prefixes in order so the player never waits for the whole range,
 * and let the foreground resume from the first unread byte on failure.
 */
internal class OrderedRangeReadAhead(val length: Int) {
    private val lock = Object()
    private var buffer: ByteArray? = null
    private var available = 0
    private var finished = false
    private var abandoned = false

    /** Returns -1 if the producer stopped before producing the requested bytes. */
    @Throws(InterruptedIOException::class)
    fun read(position: Int, target: ByteArray, offset: Int, requested: Int): Int = synchronized(lock) {
        while (position >= available && !finished && !abandoned) {
            try {
                lock.wait()
            } catch (_: InterruptedException) {
                Thread.currentThread().interrupt()
                throw InterruptedIOException("Canceled progressive read-ahead")
            }
        }
        if (abandoned || position >= available) return@synchronized -1
        val count = minOf(requested, available - position)
        buffer!!.copyInto(target, offset, position, position + count)
        count
    }

    fun abandon() = synchronized(lock) {
        abandoned = true
        buffer = null
        lock.notifyAll()
    }

    internal fun produce(readBytes: (ByteArray, Int, Int) -> Int) {
        try {
            if (synchronized(lock) { abandoned }) return
            val data = ByteArray(length)
            var written = 0
            while (written < data.size && !synchronized(lock) { abandoned }) {
                val count = readBytes(data, written, minOf(READ_BATCH_BYTES, data.size - written))
                if (count <= 0) return
                written += count
                synchronized(lock) {
                    if (abandoned) return
                    buffer = data
                    available = written
                    lock.notifyAll()
                }
            }
        } catch (_: IOException) {
            // Prefix bytes already published are usable. The caller retries
            // the missing tail synchronously using the normal source.
        } finally {
            finish()
        }
    }

    private fun finish() = synchronized(lock) {
        finished = true
        lock.notifyAll()
    }

    companion object {
        const val MAX_BYTES = 8 * 1024 * 1024
        private const val READ_BATCH_BYTES = 64 * 1024
        // A seek may leave the old I/O blocked until its socket timeout.
        // Never queue another request or allocate another worker in that case.
        private val worker = ThreadPoolExecutor(
            1, 1, 0, TimeUnit.MILLISECONDS, SynchronousQueue(),
            { task -> Thread(task, "MEDIA-range-ahead").apply { isDaemon = true } },
        )

        fun start(length: Int, fetch: (OrderedRangeReadAhead) -> Unit): OrderedRangeReadAhead? {
            require(length in 1..MAX_BYTES)
            val range = OrderedRangeReadAhead(length)
            return try {
                worker.execute {
                    try {
                        fetch(range)
                    } finally {
                        range.finish()
                    }
                }
                range
            } catch (_: RejectedExecutionException) {
                null
            }
        }
    }
}
