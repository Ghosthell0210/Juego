package com.evorace.bet.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.ErrorOutline
import androidx.compose.material.icons.rounded.Link
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.evorace.bet.data.HealthCheckResult
import com.evorace.bet.data.ServerConfigStore
import kotlinx.coroutines.launch

@Composable
fun ServerSettingsDialog(
    currentUrl: String,
    defaultUrl: String,
    onDismiss: () -> Unit,
    onTestUrl: suspend (String) -> HealthCheckResult,
    onSaveUrl: (String) -> Result<String>,
    onResetDefault: () -> Unit
) {
    var draftUrl by remember(currentUrl) { mutableStateOf(currentUrl) }
    var testing by remember { mutableStateOf(false) }
    var probeResult by remember { mutableStateOf<HealthCheckResult?>(null) }
    var validationError by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()

    val derivedWs = remember(draftUrl) {
        ServerConfigStore.normalizeBaseUrl(draftUrl)?.let { ServerConfigStore.deriveWsUrl(it) }
    }

    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = TacticalSurface,
        titleContentColor = TacticalText,
        textContentColor = TacticalText,
        shape = RoundedCornerShape(14.dp),
        title = {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(
                    imageVector = Icons.Rounded.Link,
                    contentDescription = null,
                    tint = TacticalCyan,
                    modifier = Modifier.size(20.dp)
                )
                Spacer(modifier = Modifier.width(8.dp))
                Text(
                    text = "Servidor del backend",
                    fontSize = 17.sp,
                    fontWeight = FontWeight.Bold
                )
            }
        },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(
                    text = "Introduce la URL base del servidor Node/WebSocket (https:// o http://). El APK comprobará /api/health antes de guardar.",
                    fontSize = 12.sp,
                    color = TacticalMuted,
                    lineHeight = 16.sp
                )

                OutlinedTextField(
                    value = draftUrl,
                    onValueChange = {
                        draftUrl = it
                        validationError = null
                        probeResult = null
                    },
                    label = { Text("URL del servidor") },
                    placeholder = { Text("https://tu-servidor.run.app") },
                    singleLine = true,
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedBorderColor = TacticalCyan,
                        unfocusedBorderColor = TacticalBorder,
                        focusedTextColor = TacticalText,
                        unfocusedTextColor = TacticalText,
                        focusedLabelColor = TacticalCyan,
                        unfocusedLabelColor = TacticalMuted,
                        cursorColor = TacticalCyan
                    ),
                    modifier = Modifier.fillMaxWidth()
                )

                Surface(
                    color = TacticalBg,
                    shape = RoundedCornerShape(8.dp),
                    border = BorderStroke(1.dp, TacticalBorder),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(modifier = Modifier.padding(10.dp)) {
                        Text(
                            text = "WebSocket derivado",
                            fontSize = 10.sp,
                            color = TacticalMuted
                        )
                        Text(
                            text = derivedWs ?: "URL inválida",
                            fontSize = 11.sp,
                            fontFamily = FontFamily.Monospace,
                            color = if (derivedWs != null) TacticalCyan else TacticalRose
                        )
                    }
                }

                validationError?.let { err ->
                    Text(
                        text = err,
                        fontSize = 12.sp,
                        color = TacticalRose
                    )
                }

                probeResult?.let { res ->
                    Surface(
                        color = if (res.ok) TacticalEmerald.copy(alpha = 0.14f) else TacticalRose.copy(alpha = 0.14f),
                        shape = RoundedCornerShape(8.dp),
                        border = BorderStroke(1.dp, if (res.ok) TacticalEmerald else TacticalRose),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            modifier = Modifier.padding(10.dp)
                        ) {
                            Icon(
                                imageVector = if (res.ok) Icons.Rounded.CheckCircle else Icons.Rounded.ErrorOutline,
                                contentDescription = null,
                                tint = if (res.ok) TacticalEmerald else TacticalRose,
                                modifier = Modifier.size(18.dp)
                            )
                            Spacer(modifier = Modifier.width(8.dp))
                            Text(
                                text = res.message,
                                fontSize = 12.sp,
                                color = TacticalText
                            )
                        }
                    }
                }

                OutlinedButton(
                    onClick = {
                        validationError = null
                        probeResult = null
                        testing = true
                        scope.launch {
                            probeResult = onTestUrl(draftUrl)
                            testing = false
                        }
                    },
                    enabled = !testing && draftUrl.isNotBlank(),
                    border = BorderStroke(1.dp, TacticalCyan),
                    colors = ButtonDefaults.outlinedButtonColors(contentColor = TacticalCyan),
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(48.dp)
                ) {
                    if (testing) {
                        CircularProgressIndicator(
                            color = TacticalCyan,
                            strokeWidth = 2.dp,
                            modifier = Modifier.size(18.dp)
                        )
                        Spacer(modifier = Modifier.width(8.dp))
                        Text("Probando /api/health...")
                    } else {
                        Icon(Icons.Rounded.Refresh, contentDescription = null, modifier = Modifier.size(18.dp))
                        Spacer(modifier = Modifier.width(8.dp))
                        Text("Probar conexión")
                    }
                }

                Text(
                    text = "Predeterminada compilada:\n$defaultUrl",
                    fontSize = 10.sp,
                    color = TacticalMuted,
                    fontFamily = FontFamily.Monospace,
                    lineHeight = 14.sp
                )
            }
        },
        confirmButton = {
            Button(
                onClick = {
                    val saved = onSaveUrl(draftUrl)
                    saved.onSuccess {
                        onDismiss()
                    }.onFailure { err ->
                        validationError = err.message ?: "URL no válida"
                    }
                },
                colors = ButtonDefaults.buttonColors(
                    containerColor = TacticalCyan,
                    contentColor = TacticalVoid
                ),
                modifier = Modifier.height(48.dp)
            ) {
                Text("Guardar y reconectar", fontWeight = FontWeight.Bold)
            }
        },
        dismissButton = {
            Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                TextButton(
                    onClick = {
                        onResetDefault()
                        onDismiss()
                    },
                    modifier = Modifier.height(48.dp)
                ) {
                    Text("Restablecer", color = TacticalAmber)
                }
                TextButton(
                    onClick = onDismiss,
                    modifier = Modifier.height(48.dp)
                ) {
                    Text("Cerrar", color = TacticalMuted)
                }
            }
        }
    )
}
