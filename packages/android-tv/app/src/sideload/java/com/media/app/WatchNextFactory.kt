package com.media.app

import android.content.Context

/** Sideload/debug builds retain local launcher Continue Watching integration. */
internal fun createWatchNextPublisher(context: Context): WatchNextPublisher =
    WatchNextManager(context)
