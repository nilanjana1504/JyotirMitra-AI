
import json
from agent_tools import execute_agent_tool

# Simulated camera detections
scene_context = {
    "individual_detections": [
        {"object": "cell phone", "position": "on your left"},
        {"object": "cell phone", "position": "on your right"},
        {"object": "chair", "position": "in the centre"},
        {"object": "bottle", "position": "on your left"}
    ]
}

scene = json.dumps(scene_context)

# Test 1: Count objects
print("\nTEST 1: COUNT OBJECTS")
print(execute_agent_tool(
    intent="count_objects",
    target_object="cell phone",
    scene_context=scene
))

# Test 2: Describe the scene
print("\nTEST 2: DESCRIBE SCENE")
print(execute_agent_tool(
    intent="describe_scene",
    scene_context=scene
))

# Test 3: Locate an object
print("\nTEST 3: LOCATE OBJECT")
print(execute_agent_tool(
    intent="locate_object",
    target_object="chair",
    scene_context=scene
))
