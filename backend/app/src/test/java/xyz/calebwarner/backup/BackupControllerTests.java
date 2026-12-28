package xyz.calebwarner.backup;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.verify;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@WebMvcTest(controllers = BackupController.class, properties = "app.local-mode=true")
class BackupControllerTests {

    @Autowired
    private MockMvc mvc;

    @MockitoBean
    private Backups backups;

    @Test
    void backsUp() throws Exception {
        mvc.perform(post("/backups")).andExpect(status().isNoContent());

        verify(backups).create();
    }

    @Test
    void saysWhyABackupFailed() throws Exception {
        doThrow(new BackupFailedException("The folder does not exist")).when(backups).create();

        mvc.perform(post("/backups"))
                .andExpect(status().isInternalServerError())
                .andExpect(jsonPath("$.detail").value("The folder does not exist"));
    }
}
