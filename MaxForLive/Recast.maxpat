{
  "patcher": {
    "boxes": [
      {
        "box": {
          "id": "launch",
          "maxclass": "live.text",
          "patching_rect": [
            440,
            20,
            195,
            40
          ],
          "presentation": 1,
          "presentation_rect": [
            12,
            48,
            176,
            30
          ],
          "numinlets": 1,
          "numoutlets": 2,
          "text": "Open instrument",
          "texton": "Open instrument",
          "mode": 0,
          "parameter_enable": 1,
          "varname": "launch",
          "parameter_mappable": 0,
          "hint": "Open the Recast instrument window",
          "saved_attribute_attributes": {
            "valueof": {
              "parameter_longname": "Open Recast",
              "parameter_shortname": "Open",
              "parameter_type": 2,
              "parameter_enum": [
                "Closed",
                "Open"
              ],
              "parameter_mmin": 0,
              "parameter_mmax": 1,
              "parameter_initial_enable": 1,
              "parameter_initial": [
                0
              ],
              "parameter_invisible": 0
            }
          }
        }
      },
      {
        "box": {
          "id": "editor",
          "patcher": {
            "boxes": [
              {
                "box": {
                  "id": "stateStore",
                  "maxclass": "newobj",
                  "text": "pattr recastSession",
                  "patching_rect": [
                    300,
                    920,
                    400,
                    22
                  ],
                  "saved_attribute_attributes": {
                    "valueof": {
                      "parameter_steps": 0,
                      "parameter_exponent": 1.0,
                      "parameter_invisible": 1,
                      "parameter_unitstyle": 10,
                      "parameter_annotation_name": "",
                      "parameter_mmax": 127.0,
                      "parameter_mmin": 0.0,
                      "parameter_type": 3,
                      "parameter_initial_enable": 0,
                      "parameter_shortname": "Session",
                      "parameter_modmax": 127.0,
                      "parameter_longname": "Recast session",
                      "parameter_modmin": 0.0,
                      "parameter_linknames": 0,
                      "parameter_modmode": 0,
                      "parameter_info": "",
                      "parameter_units": "",
                      "parameter_order": 0,
                      "parameter_defer": 0,
                      "parameter_speedlim": 0.0
                    }
                  },
                  "varname": "recastSession",
                  "saved_object_attributes": {
                    "parameter_enable": 1
                  },
                  "restore": [
                    "{}"
                  ]
                }
              }
            ]
          }
        }
      }
    ]
  }
}
