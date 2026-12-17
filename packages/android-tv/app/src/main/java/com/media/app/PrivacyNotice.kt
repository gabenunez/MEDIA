package com.media.app

import android.content.Context
import androidx.appcompat.app.AlertDialog

internal fun showPrivacyNotice(context: Context) {
    AlertDialog.Builder(context)
        .setTitle(R.string.privacy_policy)
        .setMessage(R.string.tv_privacy_notice)
        .setPositiveButton(android.R.string.ok, null)
        .show()
}
